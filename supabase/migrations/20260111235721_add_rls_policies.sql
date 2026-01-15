-- Enable Row Level Security on all tables
ALTER TABLE contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;

-- Service role bypasses RLS by default, so these policies are for other roles

-- Contacts policies
-- Allow authenticated users to read contacts
CREATE POLICY "Allow authenticated read access to contacts"
ON contacts
FOR SELECT
TO authenticated
USING (true);

-- Block anonymous access to contacts
CREATE POLICY "Block anonymous access to contacts"
ON contacts
FOR ALL
TO anon
USING (false);

-- Messages policies  
-- Allow authenticated users to read messages
CREATE POLICY "Allow authenticated read access to messages"
ON messages
FOR SELECT
TO authenticated
USING (true);

-- Block anonymous access to messages
CREATE POLICY "Block anonymous access to messages"
ON messages
FOR ALL
TO anon
USING (false);

-- Note: service_role bypasses RLS entirely, so the sync process 
-- and API backend (using service key) will continue to work


