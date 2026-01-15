import { createClient, SupabaseClient } from '@supabase/supabase-js';
import OpenAI from 'openai';
import { IMessageReader, ParsedMessage } from './imessage';
import { ContactsReader, ParsedContact, NickNameCacheReader } from './contacts';

interface SyncState {
  lastSyncedMessageGuid: string | null;
  lastSyncTime: Date | null;
  totalMessagesSynced: number;
  totalContactsSynced: number;
}

export class SyncManager {
  private supabase: SupabaseClient;
  private openai: OpenAI;
  private imessageReader: IMessageReader;
  private contactsReader: ContactsReader;
  private nickNameCacheReader: NickNameCacheReader;
  private syncState: SyncState;
  private syncInterval: NodeJS.Timeout | null = null;
  private isSyncing = false;

  constructor(
    supabaseUrl: string,
    supabaseKey: string,
    openaiKey: string
  ) {
    this.supabase = createClient(supabaseUrl, supabaseKey);
    this.openai = new OpenAI({ apiKey: openaiKey });
    this.imessageReader = new IMessageReader();
    this.contactsReader = new ContactsReader();
    this.nickNameCacheReader = new NickNameCacheReader();
    this.syncState = {
      lastSyncedMessageGuid: null,
      lastSyncTime: null,
      totalMessagesSynced: 0,
      totalContactsSynced: 0,
    };
  }

  async initialize(): Promise<void> {
    console.log('Initializing sync manager...');

    // Check database availability
    if (!this.imessageReader.isAvailable()) {
      throw new Error(
        'iMessage database not accessible. Please grant Full Disk Access to this app in ' +
        'System Preferences > Security & Privacy > Privacy > Full Disk Access'
      );
    }

    // Get last synced message from Supabase
    const { data: lastMessage } = await this.supabase
      .from('messages')
      .select('guid')
      .order('date', { ascending: false })
      .limit(1)
      .single();

    if (lastMessage) {
      this.syncState.lastSyncedMessageGuid = lastMessage.guid;
      console.log(`Last synced message: ${lastMessage.guid}`);
    }

    console.log('Sync manager initialized');
  }

  async runHistoricalSync(onProgress?: (progress: number, total: number) => void): Promise<void> {
    console.log('Starting historical sync...');
    this.isSyncing = true;

    try {
      // First sync contacts
      await this.syncContacts();

      // Then sync all messages
      console.log('Fetching all messages...');
      const messages = this.imessageReader.getAllMessages();
      console.log(`Found ${messages.length} messages to sync`);

      // Process in batches
      const batchSize = 50;
      let processed = 0;

      for (let i = 0; i < messages.length; i += batchSize) {
        const batch = messages.slice(i, i + batchSize);
        await this.syncMessageBatch(batch);
        processed += batch.length;

        if (onProgress) {
          onProgress(processed, messages.length);
        }

        console.log(`Synced ${processed}/${messages.length} messages`);
      }

      if (messages.length > 0) {
        this.syncState.lastSyncedMessageGuid = messages[0].guid;
      }
      this.syncState.totalMessagesSynced = messages.length;
      this.syncState.lastSyncTime = new Date();

      console.log('Historical sync complete!');
    } finally {
      this.isSyncing = false;
    }
  }

  async syncContacts(): Promise<void> {
    console.log('Syncing contacts...');
    const contacts = this.contactsReader.getAllContacts();
    console.log(`Found ${contacts.length} contacts`);

    for (const contact of contacts) {
      await this.upsertContact(contact);
    }

    this.syncState.totalContactsSynced = contacts.length;
    console.log(`Synced ${contacts.length} contacts`);
  }

  private async upsertContact(contact: ParsedContact): Promise<void> {
    // Try to get photo from multiple sources
    let photoUrl: string | null = null;
    let photoData: Buffer | null = null;

    // First try: ContactsReader (from AddressBook metadata)
    if (contact.photoPath) {
      photoData = this.contactsReader.getContactPhoto(contact.photoPath);
    }

    // Second try: NickNameCache (iMessage profile photos)
    if (!photoData) {
      // Try each phone number to find a cached photo
      for (const phoneNumber of contact.phoneNumbers) {
        photoData = this.nickNameCacheReader.getPhotoForHandle(phoneNumber);
        if (photoData) break;
      }
      // Also try emails
      if (!photoData) {
        for (const email of contact.emails) {
          photoData = this.nickNameCacheReader.getPhotoForHandle(email);
          if (photoData) break;
        }
      }
    }

    // Upload photo if we found one
    if (photoData) {
      photoUrl = await this.uploadContactPhoto(contact.id, photoData);
    }

    // For each phone number, create/update a contact record
    for (const phoneNumber of contact.phoneNumbers) {
      const { error } = await this.supabase
        .from('contacts')
        .upsert(
          {
            phone_number: phoneNumber,
            display_name: contact.displayName,
            photo_url: photoUrl,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'phone_number' }
        );

      if (error) {
        console.error(`Error upserting contact ${contact.displayName}:`, error);
      }
    }

    // Also create records for email addresses (for iMessage via email)
    for (const email of contact.emails) {
      const { error } = await this.supabase
        .from('contacts')
        .upsert(
          {
            phone_number: email, // Using phone_number column for emails too
            display_name: contact.displayName,
            photo_url: photoUrl,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'phone_number' }
        );

      if (error) {
        console.error(`Error upserting contact email ${email}:`, error);
      }
    }
  }

  private async uploadContactPhoto(contactId: string, photoData: Buffer): Promise<string | null> {
    try {
      // Detect image type from magic bytes
      let contentType = 'image/jpeg';
      let extension = 'jpg';
      
      if (photoData[0] === 0x89 && photoData[1] === 0x50) {
        contentType = 'image/png';
        extension = 'png';
      } else if (photoData[0] === 0x47 && photoData[1] === 0x49) {
        contentType = 'image/gif';
        extension = 'gif';
      }
      
      const fileName = `${contactId}.${extension}`;
      const { error } = await this.supabase.storage
        .from('contact-photos')
        .upload(fileName, photoData, {
          contentType,
          upsert: true,
        });

      if (error) {
        console.error('Error uploading photo:', error);
        return null;
      }

      const { data } = this.supabase.storage
        .from('contact-photos')
        .getPublicUrl(fileName);

      return data.publicUrl;
    } catch (error) {
      console.error('Error uploading photo:', error);
      return null;
    }
  }

  private async syncMessageBatch(messages: ParsedMessage[]): Promise<void> {
    // Generate embeddings for messages
    const textsToEmbed = messages.map((m) => m.text);
    const embeddings = await this.generateEmbeddings(textsToEmbed);

    // Look up contact IDs for each message
    const messagesWithContacts = await Promise.all(
      messages.map(async (msg, idx) => {
        const contactId = await this.getContactIdForHandle(msg.handle_id);
        return {
          guid: msg.guid,
          text: msg.text,
          date: msg.date.toISOString(),
          is_from_me: msg.is_from_me,
          contact_id: contactId,
          handle_id: msg.handle_id,
          chat_id: msg.chat_id,
          embedding: embeddings[idx] || null,
        };
      })
    );

    // Upsert messages
    const { error } = await this.supabase
      .from('messages')
      .upsert(messagesWithContacts, { onConflict: 'guid' });

    if (error) {
      console.error('Error upserting messages:', error);
    }
  }

  private async getContactIdForHandle(handle: string): Promise<string | null> {
    if (!handle) return null;

    // Normalize the handle
    const normalized = handle.replace(/[^\d+@.a-zA-Z]/g, '');

    // Try exact match first
    const { data } = await this.supabase
      .from('contacts')
      .select('id')
      .eq('phone_number', normalized)
      .limit(1)
      .single();

    if (data) return data.id;

    // Try matching last 10 digits (for phone numbers)
    if (normalized.match(/^\+?\d+$/)) {
      const last10 = normalized.slice(-10);
      const { data: fuzzyMatch } = await this.supabase
        .from('contacts')
        .select('id')
        .ilike('phone_number', `%${last10}`)
        .limit(1)
        .single();

      if (fuzzyMatch) return fuzzyMatch.id;
    }

    return null;
  }

  private async generateEmbeddings(texts: string[]): Promise<(number[] | null)[]> {
    if (texts.length === 0) return [];

    try {
      // Filter out empty texts
      const validTexts = texts.map((t) => t.trim()).filter((t) => t.length > 0);
      
      if (validTexts.length === 0) {
        return texts.map(() => null);
      }

      // Batch in groups of 100
      const batchSize = 100;
      const allEmbeddings: number[][] = [];

      for (let i = 0; i < validTexts.length; i += batchSize) {
        const batch = validTexts.slice(i, i + batchSize);
        const response = await this.openai.embeddings.create({
          model: 'text-embedding-3-small',
          input: batch,
          dimensions: 1536,
        });

        allEmbeddings.push(...response.data.map((d) => d.embedding));
      }

      // Map back to original indices
      let embeddingIdx = 0;
      return texts.map((t) => {
        if (t.trim().length === 0) {
          return null;
        }
        return allEmbeddings[embeddingIdx++] || null;
      });
    } catch (error) {
      console.error('Error generating embeddings:', error);
      return texts.map(() => null);
    }
  }

  async runIncrementalSync(): Promise<void> {
    if (this.isSyncing) {
      console.log('Sync already in progress, skipping...');
      return;
    }

    this.isSyncing = true;

    try {
      console.log('Running incremental sync...');

      // Get new messages since last sync
      let newMessages: ParsedMessage[];

      if (this.syncState.lastSyncedMessageGuid) {
        newMessages = this.imessageReader.getMessagesSince(
          this.syncState.lastSyncedMessageGuid
        );
      } else {
        // No previous sync, get recent messages
        newMessages = this.imessageReader.getRecentMessages(100);
      }

      if (newMessages.length === 0) {
        console.log('No new messages to sync');
        return;
      }

      console.log(`Found ${newMessages.length} new messages`);

      // Sync contacts first (in case there are new contacts)
      await this.syncContacts();

      // Sync messages
      await this.syncMessageBatch(newMessages);

      // Update sync state
      this.syncState.lastSyncedMessageGuid = newMessages[0].guid;
      this.syncState.totalMessagesSynced += newMessages.length;
      this.syncState.lastSyncTime = new Date();

      console.log(`Incremental sync complete. Total messages synced: ${this.syncState.totalMessagesSynced}`);
    } catch (error) {
      console.error('Error during incremental sync:', error);
    } finally {
      this.isSyncing = false;
    }
  }

  startPeriodicSync(intervalMs: number = 30000): void {
    console.log(`Starting periodic sync every ${intervalMs / 1000} seconds`);

    this.syncInterval = setInterval(async () => {
      await this.runIncrementalSync();
    }, intervalMs);
  }

  stopPeriodicSync(): void {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
      console.log('Periodic sync stopped');
    }
  }

  getSyncState(): SyncState {
    return { ...this.syncState };
  }

  cleanup(): void {
    this.stopPeriodicSync();
    this.imessageReader.disconnect();
    this.contactsReader.disconnect();
    this.nickNameCacheReader.disconnect();
  }
}

