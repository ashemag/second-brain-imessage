export const metadata = {
  title: 'iMessage Search Agent API',
  description: 'Slack agent for searching iMessages',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}


