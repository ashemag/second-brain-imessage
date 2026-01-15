export default function Home() {
  return (
    <main style={{ padding: '2rem', fontFamily: 'system-ui' }}>
      <h1>iMessage Search Agent API</h1>
      <p>This is an API-only application. Use the Slack integration to interact with the agent.</p>
      <p>Endpoints:</p>
      <ul>
        <li><code>POST /api/slack</code> - Slack events webhook</li>
        <li><code>GET /api/slack</code> - Health check</li>
      </ul>
    </main>
  );
}


