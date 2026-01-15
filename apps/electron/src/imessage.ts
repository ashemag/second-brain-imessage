import Database from 'better-sqlite3';
import { homedir } from 'os';
import { join } from 'path';
import { existsSync } from 'fs';

export interface RawMessage {
  guid: string;
  text: string | null;
  attributedBody: Buffer | null;
  date: number; // Apple epoch timestamp (seconds since 2001-01-01)
  is_from_me: number;
  handle_id: string;
  chat_id: string | null;
}

export interface ParsedMessage {
  guid: string;
  text: string;
  date: Date;
  is_from_me: boolean;
  handle_id: string;
  chat_id: string | null;
}

// Apple epoch starts at 2001-01-01, not 1970-01-01
const APPLE_EPOCH_OFFSET = 978307200;

// Convert Apple's timestamp (nanoseconds since 2001) to JavaScript Date
function appleTimestampToDate(timestamp: number): Date {
  // Apple stores in nanoseconds, divide by 1e9 to get seconds
  const seconds = timestamp / 1e9;
  // Add Apple epoch offset and convert to milliseconds
  return new Date((seconds + APPLE_EPOCH_OFFSET) * 1000);
}

// Extract plain text from NSKeyedArchive attributedBody blob
function extractTextFromAttributedBody(blob: Buffer | null): string | null {
  if (!blob || blob.length === 0) return null;
  
  try {
    // The attributedBody is an NSKeyedArchive containing NSAttributedString
    // The plain text is stored after the NSMutableString/NSString class marker
    // Look for the pattern: 84 01 2B (length byte) followed by the text
    
    const data = Buffer.from(blob);
    
    // Find NSString marker pattern: 84 01 2B or just look for readable text
    // Method 1: Look for the string after "NSString" marker
    let textStart = -1;
    let textLength = 0;
    
    // Search for the pattern that precedes the text content
    // Pattern: ...NSString...84 01 2B <length> <text>
    for (let i = 0; i < data.length - 4; i++) {
      // Look for 84 01 2B pattern followed by length byte
      if (data[i] === 0x84 && data[i + 1] === 0x01 && data[i + 2] === 0x2B) {
        textLength = data[i + 3];
        textStart = i + 4;
        break;
      }
      // Also try 84 01 2A pattern (alternate)
      if (data[i] === 0x84 && data[i + 1] === 0x01 && data[i + 2] === 0x2A) {
        textLength = data[i + 3];
        textStart = i + 4;
        break;
      }
    }
    
    if (textStart > 0 && textLength > 0 && textStart + textLength <= data.length) {
      const text = data.slice(textStart, textStart + textLength).toString('utf8');
      // Clean up the text - remove control characters
      // eslint-disable-next-line no-control-regex
      const cleaned = text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').trim();
      if (cleaned.length > 0) {
        return cleaned;
      }
    }
    
    // Fallback: try to find any readable UTF-8 string in the blob
    // Look for sequences of printable characters
    const str = data.toString('utf8');
    // Find the longest sequence of readable text
    const matches = str.match(/[\x20-\x7E\u00A0-\uFFFF]{10,}/g);
    if (matches && matches.length > 0) {
      // Return the first substantial match that looks like message content
      for (const match of matches) {
        // Skip if it looks like a class name or internal marker
        if (!match.includes('NS') && !match.includes('bplist')) {
          return match.trim();
        }
      }
    }
    
    return null;
  } catch {
    return null;
  }
}

export class IMessageReader {
  private db: Database.Database | null = null;
  private dbPath: string;

  constructor() {
    this.dbPath = join(homedir(), 'Library', 'Messages', 'chat.db');
  }

  isAvailable(): boolean {
    return existsSync(this.dbPath);
  }

  connect(): void {
    if (this.db) return;

    if (!this.isAvailable()) {
      throw new Error(
        `iMessage database not found at ${this.dbPath}. ` +
        'Make sure Full Disk Access is granted to this app in System Preferences > Privacy & Security.'
      );
    }

    try {
      // Open in readonly mode
      this.db = new Database(this.dbPath, { readonly: true });
      console.log('Connected to iMessage database');
    } catch (error) {
      throw new Error(
        `Failed to open iMessage database. Grant Full Disk Access in System Preferences > Privacy & Security. Error: ${error}`
      );
    }
  }

  disconnect(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  private extractText(row: RawMessage): string {
    // First try the text column
    if (row.text && row.text.trim().length > 0) {
      return row.text.trim();
    }
    
    // Then try to extract from attributedBody
    const extracted = extractTextFromAttributedBody(row.attributedBody);
    if (extracted) {
      return extracted;
    }
    
    return '';
  }

  getAllMessages(sinceDate?: Date): ParsedMessage[] {
    if (!this.db) {
      this.connect();
    }

    // Get messages that have either text OR attributedBody
    let query = `
      SELECT 
        m.guid,
        m.text,
        m.attributedBody,
        m.date,
        m.is_from_me,
        h.id as handle_id,
        c.chat_identifier as chat_id
      FROM message m
      LEFT JOIN handle h ON m.handle_id = h.ROWID
      LEFT JOIN chat_message_join cmj ON m.ROWID = cmj.message_id
      LEFT JOIN chat c ON cmj.chat_id = c.ROWID
      WHERE (m.text IS NOT NULL AND m.text != '') 
         OR (m.attributedBody IS NOT NULL AND length(m.attributedBody) > 0)
    `;

    const params: any[] = [];

    if (sinceDate) {
      // Convert JavaScript Date to Apple timestamp
      const appleTimestamp = ((sinceDate.getTime() / 1000) - APPLE_EPOCH_OFFSET) * 1e9;
      query += ' AND m.date > ?';
      params.push(appleTimestamp);
    }

    query += ' ORDER BY m.date DESC';

    const stmt = this.db!.prepare(query);
    const rows = stmt.all(...params) as RawMessage[];

    // Filter and map messages, extracting text from attributedBody if needed
    return rows
      .map((row) => {
        const text = this.extractText(row);
        return {
          guid: row.guid,
          text,
          date: appleTimestampToDate(row.date),
          is_from_me: row.is_from_me === 1,
          handle_id: row.handle_id || '',
          chat_id: row.chat_id || null,
        };
      })
      .filter((msg) => msg.text.length > 0); // Only include messages with actual text
  }

  getMessagesSince(lastGuid: string): ParsedMessage[] {
    if (!this.db) {
      this.connect();
    }

    // Get the date of the last synced message
    const lastMsgStmt = this.db!.prepare(
      'SELECT date FROM message WHERE guid = ?'
    );
    const lastMsg = lastMsgStmt.get(lastGuid) as { date: number } | undefined;

    if (!lastMsg) {
      // If we can't find the last message, get recent ones
      return this.getRecentMessages(100);
    }

    const query = `
      SELECT 
        m.guid,
        m.text,
        m.attributedBody,
        m.date,
        m.is_from_me,
        h.id as handle_id,
        c.chat_identifier as chat_id
      FROM message m
      LEFT JOIN handle h ON m.handle_id = h.ROWID
      LEFT JOIN chat_message_join cmj ON m.ROWID = cmj.message_id
      LEFT JOIN chat c ON cmj.chat_id = c.ROWID
      WHERE ((m.text IS NOT NULL AND m.text != '') 
         OR (m.attributedBody IS NOT NULL AND length(m.attributedBody) > 0))
        AND m.date > ?
      ORDER BY m.date DESC
    `;

    const stmt = this.db!.prepare(query);
    const rows = stmt.all(lastMsg.date) as RawMessage[];

    return rows
      .map((row) => {
        const text = this.extractText(row);
        return {
          guid: row.guid,
          text,
          date: appleTimestampToDate(row.date),
          is_from_me: row.is_from_me === 1,
          handle_id: row.handle_id || '',
          chat_id: row.chat_id || null,
        };
      })
      .filter((msg) => msg.text.length > 0);
  }

  getRecentMessages(limit: number = 1000): ParsedMessage[] {
    if (!this.db) {
      this.connect();
    }

    const query = `
      SELECT 
        m.guid,
        m.text,
        m.attributedBody,
        m.date,
        m.is_from_me,
        h.id as handle_id,
        c.chat_identifier as chat_id
      FROM message m
      LEFT JOIN handle h ON m.handle_id = h.ROWID
      LEFT JOIN chat_message_join cmj ON m.ROWID = cmj.message_id
      LEFT JOIN chat c ON cmj.chat_id = c.ROWID
      WHERE (m.text IS NOT NULL AND m.text != '') 
         OR (m.attributedBody IS NOT NULL AND length(m.attributedBody) > 0)
      ORDER BY m.date DESC
      LIMIT ?
    `;

    const stmt = this.db!.prepare(query);
    const rows = stmt.all(limit) as RawMessage[];

    return rows
      .map((row) => {
        const text = this.extractText(row);
        return {
          guid: row.guid,
          text,
          date: appleTimestampToDate(row.date),
          is_from_me: row.is_from_me === 1,
          handle_id: row.handle_id || '',
          chat_id: row.chat_id || null,
        };
      })
      .filter((msg) => msg.text.length > 0);
  }

  getMessageCount(): number {
    if (!this.db) {
      this.connect();
    }

    const stmt = this.db!.prepare(
      `SELECT COUNT(*) as count FROM message 
       WHERE (text IS NOT NULL AND text != '') 
          OR (attributedBody IS NOT NULL AND length(attributedBody) > 0)`
    );
    const result = stmt.get() as { count: number };
    return result.count;
  }
}
