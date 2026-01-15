import { createClient } from '@supabase/supabase-js';

if (!process.env.SUPABASE_URL) {
  throw new Error('Missing SUPABASE_URL environment variable');
}

if (!process.env.SUPABASE_SERVICE_KEY) {
  throw new Error('Missing SUPABASE_SERVICE_KEY environment variable');
}

export const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

export interface Contact {
  id: string;
  phone_number: string;
  display_name: string;
  photo_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface Message {
  id: string;
  guid: string;
  text: string;
  date: string;
  is_from_me: boolean;
  contact_id: string | null;
  handle_id: string;
  chat_id: string | null;
  embedding: number[] | null;
  created_at: string;
}

export async function getContactByName(name: string): Promise<Contact | null> {
  const { data, error } = await supabase
    .from('contacts')
    .select('*')
    .ilike('display_name', `%${name}%`)
    .limit(1)
    .single();

  if (error) {
    console.error('Error fetching contact:', error);
    return null;
  }

  return data;
}

export async function getContactByPhoneNumber(phone: string): Promise<Contact | null> {
  // Normalize phone number - remove non-digits except leading +
  const normalized = phone.replace(/[^\d+]/g, '');
  
  const { data, error } = await supabase
    .from('contacts')
    .select('*')
    .or(`phone_number.eq.${normalized},phone_number.ilike.%${normalized.slice(-10)}`)
    .limit(1)
    .single();

  if (error) {
    console.error('Error fetching contact by phone:', error);
    return null;
  }

  return data;
}

export async function getRecentMessagesWithContact(
  contactId: string,
  limit: number = 20
): Promise<Message[]> {
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .eq('contact_id', contactId)
    .order('date', { ascending: false })
    .limit(limit);

  if (error) {
    console.error('Error fetching messages:', error);
    return [];
  }

  return data || [];
}


