import Database from 'better-sqlite3';
import { homedir } from 'os';
import { join, dirname } from 'path';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { execSync } from 'child_process';

export interface RawContact {
  ZUNIQUEID: string;
  ZFIRSTNAME: string | null;
  ZLASTNAME: string | null;
  ZORGANIZATION: string | null;
  ZNICKNAME: string | null;
  phone_value: string | null;
  email_value: string | null;
}

export interface ParsedContact {
  id: string;
  displayName: string;
  phoneNumbers: string[];
  emails: string[];
  photoPath: string | null;
}

export class ContactsReader {
  private db: Database.Database | null = null;
  private dbPath: string;
  private imagesPath: string;

  constructor() {
    // macOS Contacts database location
    const contactsDir = join(homedir(), 'Library', 'Application Support', 'AddressBook');
    this.dbPath = join(contactsDir, 'AddressBook-v22.abcddb');
    this.imagesPath = join(contactsDir, 'Images');

    // On newer macOS, contacts are often in Sources subdirectory
    // Check Sources directory first as it usually has the real contacts
    const sourcesDir = join(contactsDir, 'Sources');
    if (existsSync(sourcesDir)) {
      try {
        const sources = readdirSync(sourcesDir);
        for (const source of sources) {
          const sourceDbPath = join(sourcesDir, source, 'AddressBook-v22.abcddb');
          if (existsSync(sourceDbPath)) {
            // Check if this database has more contacts than the main one
            this.dbPath = sourceDbPath;
            this.imagesPath = join(sourcesDir, source, 'Images');
            console.log(`Using contacts database from Sources: ${source}`);
            break;
          }
        }
      } catch (error) {
        console.warn('Error checking Sources directory:', error);
      }
    }

    // Fallback: Try alternative paths if the main one doesn't exist
    if (!existsSync(this.dbPath)) {
      if (existsSync(contactsDir)) {
        const files = readdirSync(contactsDir);
        const dbFile = files.find(f => f.endsWith('.abcddb'));
        if (dbFile) {
          this.dbPath = join(contactsDir, dbFile);
        }
      }
    }
  }

  isAvailable(): boolean {
    return existsSync(this.dbPath);
  }

  connect(): void {
    if (this.db) return;

    if (!this.isAvailable()) {
      console.warn(
        `Contacts database not found at ${this.dbPath}. ` +
        'Make sure Contacts access is granted to this app.'
      );
      return;
    }

    try {
      this.db = new Database(this.dbPath, { readonly: true });
      console.log('Connected to Contacts database');
    } catch (error) {
      console.error(`Failed to open Contacts database: ${error}`);
    }
  }

  disconnect(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  getAllContacts(): ParsedContact[] {
    if (!this.db) {
      this.connect();
    }

    if (!this.db) {
      console.warn('Contacts database not available');
      return [];
    }

    try {
      // Query for contacts with their phone numbers
      const query = `
        SELECT DISTINCT
          r.ZUNIQUEID,
          r.ZFIRSTNAME,
          r.ZLASTNAME,
          r.ZORGANIZATION,
          r.ZNICKNAME
        FROM ZABCDRECORD r
        WHERE r.ZUNIQUEID IS NOT NULL
      `;

      const stmt = this.db.prepare(query);
      const rows = stmt.all() as Array<{
        ZUNIQUEID: string;
        ZFIRSTNAME: string | null;
        ZLASTNAME: string | null;
        ZORGANIZATION: string | null;
        ZNICKNAME: string | null;
      }>;

      const contacts: ParsedContact[] = [];

      for (const row of rows) {
        const displayName = this.buildDisplayName(row);
        if (!displayName) continue;

        // Get phone numbers for this contact
        const phoneStmt = this.db.prepare(`
          SELECT ZFULLNUMBER 
          FROM ZABCDPHONENUMBER 
          WHERE ZOWNER IN (SELECT Z_PK FROM ZABCDRECORD WHERE ZUNIQUEID = ?)
        `);
        const phones = phoneStmt.all(row.ZUNIQUEID) as Array<{ ZFULLNUMBER: string | null }>;
        const phoneNumbers = phones
          .map(p => p.ZFULLNUMBER)
          .filter((p): p is string => p !== null)
          .map(p => this.normalizePhoneNumber(p));

        // Get email addresses for this contact
        const emailStmt = this.db.prepare(`
          SELECT ZADDRESS 
          FROM ZABCDEMAILADDRESS 
          WHERE ZOWNER IN (SELECT Z_PK FROM ZABCDRECORD WHERE ZUNIQUEID = ?)
        `);
        const emails = emailStmt.all(row.ZUNIQUEID) as Array<{ ZADDRESS: string | null }>;
        const emailAddresses = emails
          .map(e => e.ZADDRESS)
          .filter((e): e is string => e !== null);

        // Skip contacts without any phone numbers or emails
        if (phoneNumbers.length === 0 && emailAddresses.length === 0) {
          continue;
        }

        // Try to find photo
        const photoPath = this.findContactPhoto(row.ZUNIQUEID);

        contacts.push({
          id: row.ZUNIQUEID,
          displayName,
          phoneNumbers,
          emails: emailAddresses,
          photoPath,
        });
      }

      return contacts;
    } catch (error) {
      console.error('Error reading contacts:', error);
      return [];
    }
  }

  private buildDisplayName(row: {
    ZFIRSTNAME: string | null;
    ZLASTNAME: string | null;
    ZORGANIZATION: string | null;
    ZNICKNAME: string | null;
  }): string {
    const parts: string[] = [];

    if (row.ZFIRSTNAME) parts.push(row.ZFIRSTNAME);
    if (row.ZLASTNAME) parts.push(row.ZLASTNAME);

    if (parts.length > 0) {
      return parts.join(' ');
    }

    if (row.ZNICKNAME) return row.ZNICKNAME;
    if (row.ZORGANIZATION) return row.ZORGANIZATION;

    return '';
  }

  private normalizePhoneNumber(phone: string): string {
    // Remove all non-digit characters except leading +
    let normalized = phone.replace(/[^\d+]/g, '');
    
    // Ensure US numbers have +1 prefix
    if (normalized.length === 10) {
      normalized = '+1' + normalized;
    } else if (normalized.length === 11 && normalized.startsWith('1')) {
      normalized = '+' + normalized;
    }

    return normalized;
  }

  private findContactPhoto(uniqueId: string): string | null {
    // On macOS, contact photos are stored in Metadata as .abcdp plist files
    // The Metadata directory is sibling to the database
    const metadataDir = join(dirname(this.dbPath), 'Metadata');
    
    if (existsSync(metadataDir)) {
      // Look for the contact's metadata plist file
      const plistPath = join(metadataDir, `${uniqueId}:ABPerson.abcdp`);
      if (existsSync(plistPath)) {
        return plistPath;
      }
    }

    // Fallback to traditional images path
    if (existsSync(this.imagesPath)) {
      try {
        const searchPaths = [
          join(this.imagesPath, uniqueId),
          join(this.imagesPath, `${uniqueId}.abcdp`),
        ];

        for (const searchPath of searchPaths) {
          if (existsSync(searchPath)) {
            const files = readdirSync(searchPath);
            const imageFile = files.find(f => 
              f.endsWith('.jpg') || 
              f.endsWith('.jpeg') || 
              f.endsWith('.png') ||
              f === 'ABImage'
            );

            if (imageFile) {
              return join(searchPath, imageFile);
            }
          }
        }
      } catch (error) {
        console.error(`Error finding photo for contact ${uniqueId}:`, error);
      }
    }

    return null;
  }

  getContactPhoto(photoPath: string): Buffer | null {
    try {
      if (!existsSync(photoPath)) {
        return null;
      }

      // If it's a plist file, extract the image data using plutil
      if (photoPath.endsWith('.abcdp')) {
        return this.extractPhotoFromPlist(photoPath);
      }

      // Otherwise read directly
      return readFileSync(photoPath);
    } catch (error) {
      console.error(`Error reading photo ${photoPath}:`, error);
    }
    return null;
  }

  private extractPhotoFromPlist(plistPath: string): Buffer | null {
    try {
      // Convert binary plist to JSON using plutil (macOS built-in)
      const jsonOutput = execSync(
        `plutil -convert json -o - "${plistPath}"`,
        { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 }
      );
      
      const plistData = JSON.parse(jsonOutput);
      
      // The image data is typically in ABPrimaryImageData or imageData keys
      let imageBase64 = plistData.ABPrimaryImageData || 
                        plistData.imageData || 
                        plistData['com.apple.contacts.imageData'];
      
      if (!imageBase64 && plistData.$objects) {
        // NSKeyedArchiver format - look for image data in objects array
        for (const obj of plistData.$objects) {
          if (obj && typeof obj === 'object' && obj['NS.data']) {
            // This might be the image data
            imageBase64 = obj['NS.data'];
            break;
          }
        }
      }

      if (imageBase64) {
        // Handle different base64 formats
        if (typeof imageBase64 === 'string') {
          return Buffer.from(imageBase64, 'base64');
        } else if (imageBase64['NS.data']) {
          return Buffer.from(imageBase64['NS.data'], 'base64');
        }
      }
    } catch {
      // Silently fail for contacts without photos
    }
    return null;
  }
}

/**
 * Reads contact photos from iMessage's NickNameCache
 * This cache contains profile photos that iMessage users have set
 */
export class NickNameCacheReader {
  private cacheDir: string;
  private keystoreDb: Database.Database | null = null;
  private phoneToHash: Map<string, string> = new Map();

  constructor() {
    this.cacheDir = join(homedir(), 'Library', 'Messages', 'NickNameCache');
  }

  isAvailable(): boolean {
    return existsSync(this.cacheDir);
  }

  connect(): void {
    if (this.keystoreDb) return;

    const dbPath = join(this.cacheDir, 'archivedNicknamesKeyStore.db');
    if (!existsSync(dbPath)) {
      console.warn('NickNameCache keystore not found');
      return;
    }

    try {
      this.keystoreDb = new Database(dbPath, { readonly: true });
      this.loadPhoneToHashMapping();
      console.log(`Loaded ${this.phoneToHash.size} nickname photo mappings`);
    } catch (error) {
      console.error('Failed to open NickNameCache keystore:', error);
    }
  }

  disconnect(): void {
    if (this.keystoreDb) {
      this.keystoreDb.close();
      this.keystoreDb = null;
    }
    this.phoneToHash.clear();
  }

  private loadPhoneToHashMapping(): void {
    if (!this.keystoreDb) return;

    try {
      const rows = this.keystoreDb.prepare('SELECT key, value FROM kvtable').all() as Array<{
        key: string;
        value: Buffer;
      }>;

      for (const row of rows) {
        const hash = this.extractHashFromPlist(row.value);
        if (hash) {
          // Normalize the phone number for lookup
          const normalized = this.normalizeHandle(row.key);
          this.phoneToHash.set(normalized, hash);
          this.phoneToHash.set(row.key, hash); // Also store original
        }
      }
    } catch (error) {
      console.error('Error loading phone to hash mapping:', error);
    }
  }

  private extractHashFromPlist(plistData: Buffer): string | null {
    try {
      const tmpPath = '/tmp/nickname_temp.plist';
      writeFileSync(tmpPath, plistData);
      
      const xml = execSync(`plutil -convert xml1 -o - "${tmpPath}"`, { 
        encoding: 'utf8',
        maxBuffer: 1024 * 1024 
      });
      
      // Look for base64-encoded hash (ends with ==)
      const matches = xml.match(/[A-Za-z0-9+/]{20,}=+/g);
      if (matches) {
        // The first long base64 string is typically the record identifier
        return matches[0];
      }
    } catch {
      // Silently fail
    }
    return null;
  }

  private normalizeHandle(handle: string): string {
    // Remove all non-digit characters except leading +
    let normalized = handle.replace(/[^\d+@.a-zA-Z]/g, '');
    
    // For phone numbers, ensure consistent format
    if (normalized.match(/^\+?\d+$/)) {
      const digits = normalized.replace(/\D/g, '');
      if (digits.length === 10) {
        normalized = '+1' + digits;
      } else if (digits.length === 11 && digits.startsWith('1')) {
        normalized = '+' + digits;
      }
    }
    
    return normalized;
  }

  /**
   * Get photo for a handle (phone number or email)
   */
  getPhotoForHandle(handle: string): Buffer | null {
    if (!this.isAvailable()) return null;
    
    if (!this.keystoreDb) {
      this.connect();
    }

    // Try to find hash from mapping
    const normalized = this.normalizeHandle(handle);
    const hash = this.phoneToHash.get(normalized) || this.phoneToHash.get(handle);

    // If found, read the image file
    if (hash) {
      return this.readImageByHash(hash);
    }

    // Try direct file lookup by iterating available images
    // Some images might not have keystore entries
    return null;
  }

  private readImageByHash(hash: string): Buffer | null {
    // Try different size suffixes: -ad (full), -wd (medium), -lrwd (thumbnail)
    const suffixes = ['-ad', '-wd', '-lrwd'];
    
    for (const suffix of suffixes) {
      const imagePath = join(this.cacheDir, hash + suffix);
      if (existsSync(imagePath)) {
        try {
          return readFileSync(imagePath);
        } catch (error) {
          console.error(`Error reading image ${imagePath}:`, error);
        }
      }
    }
    
    return null;
  }

  /**
   * Get all available photos with their handles
   */
  getAllPhotos(): Map<string, Buffer> {
    if (!this.keystoreDb) {
      this.connect();
    }

    const photos = new Map<string, Buffer>();
    
    for (const [handle, hash] of this.phoneToHash) {
      const photo = this.readImageByHash(hash);
      if (photo) {
        photos.set(handle, photo);
      }
    }

    return photos;
  }
}

