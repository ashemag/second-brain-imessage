-- Enable the pgvector extension for embeddings
CREATE EXTENSION IF NOT EXISTS vector;

-- Contacts table
CREATE TABLE IF NOT EXISTS contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_number TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  photo_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create index on phone_number for fast lookups
CREATE INDEX IF NOT EXISTS idx_contacts_phone_number ON contacts(phone_number);
CREATE INDEX IF NOT EXISTS idx_contacts_display_name ON contacts(display_name);

-- Messages table with embedding support
CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guid TEXT UNIQUE NOT NULL, -- iMessage GUID to prevent duplicates
  text TEXT,
  date TIMESTAMPTZ NOT NULL,
  is_from_me BOOLEAN NOT NULL DEFAULT FALSE,
  contact_id UUID REFERENCES contacts(id),
  handle_id TEXT NOT NULL, -- The phone number or email
  chat_id TEXT, -- Chat identifier for group chats
  embedding vector(1536), -- OpenAI text-embedding-3-small dimension
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create indexes for efficient querying
CREATE INDEX IF NOT EXISTS idx_messages_date ON messages(date DESC);
CREATE INDEX IF NOT EXISTS idx_messages_contact_id ON messages(contact_id);
CREATE INDEX IF NOT EXISTS idx_messages_handle_id ON messages(handle_id);
CREATE INDEX IF NOT EXISTS idx_messages_guid ON messages(guid);

-- Create vector index for semantic search using HNSW
CREATE INDEX IF NOT EXISTS idx_messages_embedding ON messages 
  USING hnsw (embedding vector_cosine_ops);

-- Function to match messages using cosine similarity
CREATE OR REPLACE FUNCTION match_messages(
  query_embedding vector(1536),
  match_threshold FLOAT DEFAULT 0.5,
  match_count INT DEFAULT 10,
  filter_contact_id UUID DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  guid TEXT,
  text TEXT,
  date TIMESTAMPTZ,
  is_from_me BOOLEAN,
  contact_id UUID,
  handle_id TEXT,
  chat_id TEXT,
  created_at TIMESTAMPTZ,
  similarity FLOAT
)
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN QUERY
  SELECT
    m.id,
    m.guid,
    m.text,
    m.date,
    m.is_from_me,
    m.contact_id,
    m.handle_id,
    m.chat_id,
    m.created_at,
    1 - (m.embedding <=> query_embedding) AS similarity
  FROM messages m
  WHERE 
    m.embedding IS NOT NULL
    AND (filter_contact_id IS NULL OR m.contact_id = filter_contact_id)
    AND 1 - (m.embedding <=> query_embedding) > match_threshold
  ORDER BY m.embedding <=> query_embedding
  LIMIT match_count;
END;
$$;

-- Function to update the updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger to auto-update updated_at on contacts
CREATE TRIGGER update_contacts_updated_at
  BEFORE UPDATE ON contacts
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- Storage bucket for contact photos (run this in Supabase dashboard)
-- INSERT INTO storage.buckets (id, name, public) VALUES ('contact-photos', 'contact-photos', true);

-- RLS Policies (enable RLS and add policies as needed)
-- ALTER TABLE contacts ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE messages ENABLE ROW LEVEL SECURITY;


