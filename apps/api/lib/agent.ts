import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import { 
  semanticSearch, 
  formatSearchResultsForResponse,
  getRecentMessagesByHandle 
} from './search';
import { getContactByName, supabase } from './supabase';

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

// Define the tools for the router
const routerTools: OpenAI.ChatCompletionTool[] = [
  {
    type: 'function',
    function: {
      name: 'search_text_messages',
      description: 'Search through the user\'s text messages/iMessages to find relevant conversations. Use this when the user is asking about their text message history, conversations with specific people, or wants to find specific messages.',
      parameters: {
        type: 'object',
        properties: {
          search_query: {
            type: 'string',
            description: 'The semantic search query to find relevant messages. Should capture the topic/content being searched for.',
          },
          contact_first_name: {
            type: 'string',
            description: 'First name of the contact to filter messages by (optional)',
          },
          contact_last_name: {
            type: 'string',
            description: 'Last name of the contact to filter messages by (optional)',
          },
          wants_recent: {
            type: 'boolean',
            description: 'Set to true if the user is asking about their MOST RECENT or LAST messages with someone (e.g. "what did we last discuss", "recent conversation", "latest messages")',
          },
        },
        required: ['search_query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'general_response',
      description: 'Use this when the user is NOT asking about their text messages. For general questions, greetings, or topics unrelated to their iMessage history.',
      parameters: {
        type: 'object',
        properties: {
          response: {
            type: 'string',
            description: 'A brief response to the user',
          },
        },
        required: ['response'],
      },
    },
  },
];

interface RouterResult {
  isTextMessageQuery: boolean;
  searchQuery?: string;
  contactFirstName?: string;
  contactLastName?: string;
  wantsRecent?: boolean;
  generalResponse?: string;
}

async function routeQuery(userMessage: string): Promise<RouterResult> {
  const response = await openai.chat.completions.create({
    model: 'gpt-4-turbo-preview',
    messages: [
      {
        role: 'system',
        content: `You are a router that determines if a user is asking about their text messages/iMessages or asking something else.

If they mention conversations, texts, messages, or ask about what someone said/discussed, use the search_text_messages tool.
If they provide names (first name, last name, or full name), extract them for filtering.
If they use words like "last", "recent", "latest", "just", "today", "yesterday" - set wants_recent to true.
For greetings or unrelated questions, use general_response.`,
      },
      {
        role: 'user',
        content: userMessage,
      },
    ],
    tools: routerTools,
    tool_choice: 'required',
  });

  const toolCall = response.choices[0]?.message?.tool_calls?.[0];
  
  if (!toolCall) {
    return { isTextMessageQuery: false, generalResponse: "I'm here to help you search your text messages. What would you like to know?" };
  }

  const args = JSON.parse(toolCall.function.arguments);

  if (toolCall.function.name === 'search_text_messages') {
    return {
      isTextMessageQuery: true,
      searchQuery: args.search_query,
      contactFirstName: args.contact_first_name,
      contactLastName: args.contact_last_name,
      wantsRecent: args.wants_recent || false,
    };
  }

  return {
    isTextMessageQuery: false,
    generalResponse: args.response || "I'm here to help you search your text messages.",
  };
}

async function findContactPhonePattern(firstName?: string, lastName?: string): Promise<string | undefined> {
  if (!firstName && !lastName) return undefined;

  const fullName = [firstName, lastName].filter(Boolean).join(' ');
  
  // Search contacts table for matching name
  const { data } = await supabase
    .from('contacts')
    .select('phone_number')
    .ilike('display_name', `%${fullName}%`)
    .limit(1)
    .single();

  if (data?.phone_number) {
    // Extract last 10 digits for matching
    const digits = data.phone_number.replace(/\D/g, '');
    return digits.slice(-10);
  }

  return undefined;
}

async function findContactId(firstName?: string, lastName?: string): Promise<string | undefined> {
  if (!firstName && !lastName) return undefined;

  const fullName = [firstName, lastName].filter(Boolean).join(' ');
  let contact = await getContactByName(fullName);
  
  if (contact) return contact.id;

  if (firstName) {
    contact = await getContactByName(firstName);
    if (contact) return contact.id;
  }

  if (lastName) {
    contact = await getContactByName(lastName);
    if (contact) return contact.id;
  }

  return undefined;
}

async function generateClaudeResponse(
  userQuestion: string,
  messagesContext: string,
  contactName?: string
): Promise<string> {
  const systemPrompt = `You are a helpful assistant that answers questions about the user's text message history.
Be concise and direct in your responses. Reference information from the provided messages.
Messages are shown in reverse chronological order (most recent first).
If the messages don't contain relevant information, say so briefly.`;

  const userPrompt = `Question: ${userQuestion}

Here are text messages from the user's history${contactName ? ` with ${contactName}` : ''} (most recent first):
${messagesContext}

Answer the question based on these messages. Be concise.`;

  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 1000,
    messages: [
      {
        role: 'user',
        content: userPrompt,
      },
    ],
    system: systemPrompt,
  });

  const textContent = response.content.find(block => block.type === 'text');
  return textContent?.text || 'I could not generate a response.';
}

export async function handleAgentQuery(userMessage: string): Promise<string> {
  try {
    // Step 1: Route the query using OpenAI
    const routerResult = await routeQuery(userMessage);
    console.log('Router result:', routerResult);

    if (!routerResult.isTextMessageQuery) {
      return routerResult.generalResponse || "I'm here to help you search your text messages. What would you like to know?";
    }

    const contactName = [routerResult.contactFirstName, routerResult.contactLastName]
      .filter(Boolean)
      .join(' ') || undefined;

    let searchResults;

    // Step 2: If user wants recent messages with a specific contact, get them by recency
    if (routerResult.wantsRecent && contactName) {
      console.log('Getting recent messages for contact:', contactName);
      
      const phonePattern = await findContactPhonePattern(
        routerResult.contactFirstName,
        routerResult.contactLastName
      );
      
      if (phonePattern) {
        searchResults = await getRecentMessagesByHandle(phonePattern, 30);
        console.log(`Found ${searchResults.length} recent messages by phone pattern`);
      }
    }

    // Step 3: If no results from recent search, fall back to semantic search
    if (!searchResults || searchResults.length === 0) {
      const contactId = await findContactId(
        routerResult.contactFirstName,
        routerResult.contactLastName
      );

      let searchQuery = routerResult.searchQuery || userMessage;
      if (contactName && !searchQuery.toLowerCase().includes(contactName.toLowerCase())) {
        searchQuery = `${contactName} ${searchQuery}`;
      }

      searchResults = await semanticSearch(searchQuery, 50, contactId, 0.1);

      if (searchResults.length === 0 && contactId) {
        console.log('No results with contact filter, searching all messages...');
        searchResults = await semanticSearch(searchQuery, 50, undefined, 0.1);
      }

      if (searchResults.length === 0) {
        searchResults = await semanticSearch(userMessage, 50, undefined, 0.05);
      }
    }

    if (searchResults.length === 0) {
      return `I couldn't find any relevant messages. Try rephrasing your question.`;
    }

    console.log(`Found ${searchResults.length} messages`);

    // Step 4: Format and generate response
    const messagesContext = formatSearchResultsForResponse(searchResults);
    const response = await generateClaudeResponse(userMessage, messagesContext, contactName);

    return response;

  } catch (error) {
    console.error('Error handling agent query:', error);
    return 'Sorry, I encountered an error while searching your messages. Please try again.';
  }
}
