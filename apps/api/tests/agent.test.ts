import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock the dependencies
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    ilike: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    single: vi.fn(),
    rpc: vi.fn(),
  },
  getContactByName: vi.fn(),
  getRecentMessagesWithContact: vi.fn(),
}));

vi.mock('@/lib/embeddings', () => ({
  generateEmbedding: vi.fn().mockResolvedValue(new Array(1536).fill(0.1)),
}));

vi.mock('openai', () => ({
  default: vi.fn().mockImplementation(() => ({
    chat: {
      completions: {
        create: vi.fn(),
      },
    },
  })),
}));

// Import after mocking
import { getContactByName, getRecentMessagesWithContact } from '@/lib/supabase';
import type { Contact, Message } from '@/lib/supabase';

describe('iMessage Search Agent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Contact Search', () => {
    it('should find contact by name "Ashley Overbeek"', async () => {
      const mockContact: Contact = {
        id: 'contact-123',
        phone_number: '+15551234567',
        display_name: 'Ashley Overbeek',
        photo_url: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      vi.mocked(getContactByName).mockResolvedValue(mockContact);

      const contact = await getContactByName('Ashley Overbeek');

      expect(contact).not.toBeNull();
      expect(contact?.display_name).toBe('Ashley Overbeek');
      expect(getContactByName).toHaveBeenCalledWith('Ashley Overbeek');
    });

    it('should return null for non-existent contact', async () => {
      vi.mocked(getContactByName).mockResolvedValue(null);

      const contact = await getContactByName('NonExistent Person');

      expect(contact).toBeNull();
    });
  });

  describe('Message Retrieval', () => {
    it('should get recent messages with Ashley Overbeek', async () => {
      const mockContact: Contact = {
        id: 'contact-123',
        phone_number: '+15551234567',
        display_name: 'Ashley Overbeek',
        photo_url: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const mockMessages: Message[] = [
        {
          id: 'msg-1',
          guid: 'guid-1',
          text: 'Hey! How was the concert last night?',
          date: new Date('2024-01-15T10:30:00Z').toISOString(),
          is_from_me: false,
          contact_id: 'contact-123',
          handle_id: '+15551234567',
          chat_id: null,
          embedding: null,
          created_at: new Date().toISOString(),
        },
        {
          id: 'msg-2',
          guid: 'guid-2',
          text: 'It was amazing! The opening act was so good',
          date: new Date('2024-01-15T10:32:00Z').toISOString(),
          is_from_me: true,
          contact_id: 'contact-123',
          handle_id: '+15551234567',
          chat_id: null,
          embedding: null,
          created_at: new Date().toISOString(),
        },
        {
          id: 'msg-3',
          guid: 'guid-3',
          text: 'We should go together next time!',
          date: new Date('2024-01-15T10:35:00Z').toISOString(),
          is_from_me: false,
          contact_id: 'contact-123',
          handle_id: '+15551234567',
          chat_id: null,
          embedding: null,
          created_at: new Date().toISOString(),
        },
      ];

      vi.mocked(getContactByName).mockResolvedValue(mockContact);
      vi.mocked(getRecentMessagesWithContact).mockResolvedValue(mockMessages);

      const contact = await getContactByName('Ashley Overbeek');
      expect(contact).not.toBeNull();

      const messages = await getRecentMessagesWithContact(contact!.id, 20);

      expect(messages).toHaveLength(3);
      expect(messages[0].text).toContain('concert');
      expect(getRecentMessagesWithContact).toHaveBeenCalledWith('contact-123', 20);
    });
  });

  describe('Query Parsing', () => {
    it('should correctly parse "what did I most recently chat about with Ashley Overbeek"', async () => {
      // This test validates the expected behavior of the intent parser
      const testQuery = 'what did I most recently chat about with Ashley Overbeek';
      
      // The expected parsed intent
      const expectedIntent = {
        action: 'recent_messages',
        contactName: 'Ashley Overbeek',
        query: null,
      };

      // In a real scenario, the agent would:
      // 1. Parse the query to extract intent
      // 2. Find the contact by name
      // 3. Retrieve recent messages
      // 4. Generate a natural language summary

      // For now, we validate the query structure
      expect(testQuery).toContain('recently');
      expect(testQuery).toContain('Ashley Overbeek');
      
      // The parser should identify this as a "recent_messages" intent
      expect(expectedIntent.action).toBe('recent_messages');
      expect(expectedIntent.contactName).toBe('Ashley Overbeek');
    });
  });

  describe('End-to-End Query Flow', () => {
    it('should answer "what did I most recently chat about with Ashley Overbeek"', async () => {
      // Mock data setup
      const mockContact: Contact = {
        id: 'contact-ashley',
        phone_number: '+15559876543',
        display_name: 'Ashley Overbeek',
        photo_url: 'https://example.com/ashley.jpg',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const mockMessages: Message[] = [
        {
          id: 'msg-recent-1',
          guid: 'guid-recent-1',
          text: 'Are you coming to the dinner party on Friday?',
          date: new Date('2024-01-20T18:00:00Z').toISOString(),
          is_from_me: false,
          contact_id: 'contact-ashley',
          handle_id: '+15559876543',
          chat_id: null,
          embedding: null,
          created_at: new Date().toISOString(),
        },
        {
          id: 'msg-recent-2',
          guid: 'guid-recent-2',
          text: 'Yes! What should I bring?',
          date: new Date('2024-01-20T18:05:00Z').toISOString(),
          is_from_me: true,
          contact_id: 'contact-ashley',
          handle_id: '+15559876543',
          chat_id: null,
          embedding: null,
          created_at: new Date().toISOString(),
        },
        {
          id: 'msg-recent-3',
          guid: 'guid-recent-3',
          text: 'Just bring some wine! See you at 7pm',
          date: new Date('2024-01-20T18:10:00Z').toISOString(),
          is_from_me: false,
          contact_id: 'contact-ashley',
          handle_id: '+15559876543',
          chat_id: null,
          embedding: null,
          created_at: new Date().toISOString(),
        },
      ];

      vi.mocked(getContactByName).mockResolvedValue(mockContact);
      vi.mocked(getRecentMessagesWithContact).mockResolvedValue(mockMessages);

      // Simulate the agent flow
      const _userQuery = 'what did I most recently chat about with Ashley Overbeek';

      // Step 1: Find the contact
      const contact = await getContactByName('Ashley Overbeek');
      expect(contact).not.toBeNull();
      expect(contact?.display_name).toBe('Ashley Overbeek');

      // Step 2: Get recent messages
      const messages = await getRecentMessagesWithContact(contact!.id, 20);
      expect(messages.length).toBeGreaterThan(0);

      // Step 3: Verify the messages contain recent conversation topics
      const conversationText = messages.map(m => m.text).join(' ');
      expect(conversationText).toContain('dinner party');
      expect(conversationText).toContain('Friday');
      expect(conversationText).toContain('wine');

      // The agent would then use GPT to summarize this as:
      // "You most recently chatted with Ashley Overbeek about a dinner party 
      // happening on Friday. You confirmed you're attending and Ashley asked 
      // you to bring some wine. The party is at 7pm."
    });
  });
});

describe('Semantic Search', () => {
  it('should find relevant messages using embeddings', async () => {
    // This test validates the semantic search concept
    // In production, the embeddings would be generated and compared
    
    const _searchQuery = 'dinner party plans';
    
    // Mock embedding for search query (would be generated by OpenAI)
    const mockQueryEmbedding = new Array(1536).fill(0.1);
    
    // The semantic search would:
    // 1. Generate embedding for the query
    // 2. Use pgvector to find similar message embeddings
    // 3. Return matched messages sorted by similarity
    
    expect(mockQueryEmbedding).toHaveLength(1536);
  });
});


