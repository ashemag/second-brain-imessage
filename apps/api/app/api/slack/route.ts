import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { handleAgentQuery } from '@/lib/agent';

// Verify Slack request signature
function verifySlackSignature(
  signingSecret: string,
  signature: string,
  timestamp: string,
  body: string
): boolean {
  if (!signingSecret) return false;
  if (!signature) return false;
  if (!signature.startsWith('v0=')) return false;

  const fiveMinutesAgo = Math.floor(Date.now() / 1000) - 60 * 5;
  
  const ts = Number.parseInt(timestamp, 10);
  if (!Number.isFinite(ts) || ts < fiveMinutesAgo) {
    return false;
  }

  const sigBasestring = `v0:${timestamp}:${body}`;
  const mySignature = 'v0=' + crypto
    .createHmac('sha256', signingSecret)
    .update(sigBasestring)
    .digest('hex');

  const a = Buffer.from(mySignature);
  const b = Buffer.from(signature);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.text();
    const payload = JSON.parse(body);

    // Handle URL verification challenge
    if (payload.type === 'url_verification') {
      return NextResponse.json({ challenge: payload.challenge });
    }

    // Verify signature (skip in development for testing)
    if (process.env.NODE_ENV === 'production') {
      const signature = request.headers.get('x-slack-signature') || '';
      const timestamp = request.headers.get('x-slack-request-timestamp') || '';
      const signingSecret = process.env.SLACK_SIGNING_SECRET || '';

      if (!verifySlackSignature(signingSecret, signature, timestamp, body)) {
        return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
      }
    }

    // Handle events
    if (payload.type === 'event_callback') {
      const event = payload.event;

      // Handle app mentions
      if (event.type === 'app_mention') {
        // Remove the bot mention from the message
        const userMessage = event.text.replace(/<@[A-Z0-9]+>/g, '').trim();
        
        // Process in background to avoid timeout
        processSlackMessage(event.channel, userMessage, event.thread_ts || event.ts);
        
        // Return immediately to acknowledge receipt
        return NextResponse.json({ ok: true });
      }

      // Handle direct messages
      if (event.type === 'message' && !event.bot_id && event.channel_type === 'im') {
        const userMessage = event.text;
        
        processSlackMessage(event.channel, userMessage, event.thread_ts || event.ts);
        
        return NextResponse.json({ ok: true });
      }

      // Optional: handle messages in a single configured channel (useful for a "home channel" UX)
      const allowedChannelId = process.env.SLACK_ALLOWED_CHANNEL_ID;
      if (
        allowedChannelId &&
        event.type === 'message' &&
        !event.bot_id &&
        event.channel === allowedChannelId
      ) {
        // Process with thinking indicator
        processChannelMessage(event.channel, event.text, event.ts);
        return NextResponse.json({ ok: true });
      }
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Error handling Slack event:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

async function processSlackMessage(
  channel: string,
  userMessage: string,
  threadTs: string
) {
  try {
    const response = await handleAgentQuery(userMessage);
    
    // Send response back to Slack
    await sendSlackMessage(channel, response, threadTs);
  } catch (error) {
    console.error('Error processing message:', error);
    await sendSlackMessage(
      channel,
      'Sorry, I encountered an error processing your request.',
      threadTs
    );
  }
}

async function sendSlackMessage(
  channel: string,
  text: string,
  threadTs?: string
) {
  const botToken = process.env.SLACK_BOT_TOKEN;
  
  if (!botToken) {
    console.error('Missing SLACK_BOT_TOKEN');
    return;
  }

  await fetch('https://slack.com/api/chat.postMessage', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${botToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      channel,
      text,
      thread_ts: threadTs,
    }),
  });
}

async function addReaction(channel: string, timestamp: string, emoji: string) {
  const botToken = process.env.SLACK_BOT_TOKEN;
  
  if (!botToken) {
    console.error('Missing SLACK_BOT_TOKEN');
    return;
  }

  await fetch('https://slack.com/api/reactions.add', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${botToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      channel,
      timestamp,
      name: emoji,
    }),
  });
}

async function removeReaction(channel: string, timestamp: string, emoji: string) {
  const botToken = process.env.SLACK_BOT_TOKEN;
  
  if (!botToken) {
    console.error('Missing SLACK_BOT_TOKEN');
    return;
  }

  await fetch('https://slack.com/api/reactions.remove', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${botToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      channel,
      timestamp,
      name: emoji,
    }),
  });
}

async function processChannelMessage(channel: string, userMessage: string, messageTs: string) {
  const thinkingEmoji = 'thought_balloon';
  
  try {
    // Add thinking emoji
    await addReaction(channel, messageTs, thinkingEmoji);
    
    // Process the message with the agent
    const response = await handleAgentQuery(userMessage);
    
    // Send response
    await sendSlackMessage(channel, response, messageTs);
    
    // Remove thinking emoji
    await removeReaction(channel, messageTs, thinkingEmoji);
  } catch (error) {
    console.error('Error processing channel message:', error);
    // Try to remove thinking emoji even on error
    await removeReaction(channel, messageTs, thinkingEmoji);
    // Send error message
    await sendSlackMessage(
      channel,
      'Sorry, I encountered an error processing your request.',
      messageTs
    );
  }
}

// Also support slash commands
export async function GET(_request: NextRequest) {
  return NextResponse.json({ 
    status: 'ok', 
    message: 'iMessage Search Agent is running' 
  });
}

