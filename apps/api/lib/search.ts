import { supabase, Message, Contact, getContactByName, getRecentMessagesWithContact } from './supabase';
import { generateEmbedding } from './embeddings';

export interface SearchResult {
  message: Message;
  contact: Contact | null;
  similarity: number;
}

// Get recent messages with a contact by handle_id pattern (bypasses contact_id linking issues)
export async function getRecentMessagesByHandle(
  handlePattern: string,
  limit: number = 30
): Promise<SearchResult[]> {
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .ilike('handle_id', `%${handlePattern}%`)
    .order('date', { ascending: false })
    .limit(limit);

  if (error || !data) {
    console.error('Error fetching recent messages by handle:', error);
    return [];
  }

  // Get contact info for this handle
  const { data: contactData } = await supabase
    .from('contacts')
    .select('*')
    .ilike('phone_number', `%${handlePattern}%`)
    .limit(1)
    .single();

  return data.map(msg => ({
    message: msg,
    contact: contactData || null,
    similarity: 1.0, // Recent messages get full "relevance"
  }));
}

export async function semanticSearch(
  query: string,
  limit: number = 10,
  contactId?: string,
  threshold: number = 0.15
): Promise<SearchResult[]> {
  const queryEmbedding = await generateEmbedding(query);

  // Use Supabase's pgvector for similarity search with low threshold for broad results
  const rpcQuery = supabase.rpc('match_messages', {
    query_embedding: queryEmbedding,
    match_threshold: threshold,
    match_count: limit,
    filter_contact_id: contactId || null,
  });

  const { data, error } = await rpcQuery;

  if (error) {
    console.error('Error performing semantic search:', error);
    return [];
  }

  // Fetch contact info for each result
  const results: SearchResult[] = [];
  for (const item of data || []) {
    let contact: Contact | null = null;
    if (item.contact_id) {
      const { data: contactData } = await supabase
        .from('contacts')
        .select('*')
        .eq('id', item.contact_id)
        .single();
      contact = contactData;
    }

    results.push({
      message: {
        id: item.id,
        guid: item.guid,
        text: item.text,
        date: item.date,
        is_from_me: item.is_from_me,
        contact_id: item.contact_id,
        handle_id: item.handle_id,
        chat_id: item.chat_id,
        embedding: null, // Don't return the embedding
        created_at: item.created_at,
      },
      contact,
      similarity: item.similarity,
    });
  }

  return results;
}

export async function searchMessagesWithContact(
  contactName: string,
  query?: string
): Promise<{ contact: Contact | null; messages: Message[]; searchResults?: SearchResult[] }> {
  const contact = await getContactByName(contactName);

  if (!contact) {
    return { contact: null, messages: [] };
  }

  if (query) {
    // Semantic search within this contact's messages
    const searchResults = await semanticSearch(query, 10, contact.id);
    return { contact, messages: [], searchResults };
  }

  // Get recent messages
  const messages = await getRecentMessagesWithContact(contact.id, 20);
  return { contact, messages };
}

export function formatMessagesForResponse(
  messages: Message[],
  contact: Contact | null
): string {
  if (messages.length === 0) {
    return 'No messages found.';
  }

  const contactName = contact?.display_name || 'Unknown';
  const formatted = messages
    .slice(0, 10)
    .map((m) => {
      const sender = m.is_from_me ? 'You' : contactName;
      const date = new Date(m.date).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      return `[${date}] ${sender}: ${m.text}`;
    })
    .join('\n');

  return `Recent messages with ${contactName}:\n\n${formatted}`;
}

export function formatSearchResultsForResponse(
  results: SearchResult[],
  contact?: Contact | null
): string {
  if (results.length === 0) {
    return 'No matching messages found.';
  }

  // Include all results for more context
  const formatted = results
    .map((r) => {
      const contactName = r.contact?.display_name || contact?.display_name || 'Unknown';
      const sender = r.message.is_from_me ? 'You' : contactName;
      const date = new Date(r.message.date).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      return `[${date}] ${sender}: ${r.message.text}`;
    })
    .join('\n');

  const header = contact
    ? `Messages with ${contact.display_name}:`
    : 'Matching messages:';

  return `${header}\n\n${formatted}`;
}

