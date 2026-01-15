# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in this project, please report it privately.

**Do NOT open a public GitHub issue for security vulnerabilities.**

Instead, please email the maintainers directly or use GitHub's private vulnerability reporting feature.

### What to Include

- Description of the vulnerability
- Steps to reproduce
- Potential impact
- Suggested fix (if any)

### Response Timeline

- **Acknowledgment**: Within 48 hours
- **Initial assessment**: Within 1 week
- **Resolution**: Depends on severity and complexity

## Security Considerations

This project handles sensitive data (personal messages and contacts). Please be aware of:

### Data Privacy

- **iMessage data** is read from the local macOS database and synced to your Supabase instance
- **Contact information** including names, phone numbers, and photos are uploaded
- All data is stored in YOUR Supabase project—you control access

### API Keys

- Never commit API keys or secrets to the repository
- Use environment variables for all sensitive configuration
- The `.gitignore` excludes `.env` files by default

### Supabase Security

- Use Row Level Security (RLS) policies (included in migrations)
- Use the service role key only server-side
- Never expose the service role key to clients

### Slack Integration

- Verify Slack request signatures in production
- The signing secret should never be exposed
- Bot tokens have limited scopes

## Best Practices for Deployment

1. **Use environment variables** for all secrets
2. **Enable RLS** on all Supabase tables
3. **Deploy the API** to a platform with HTTPS (Vercel, etc.)
4. **Rotate keys** periodically
5. **Monitor access logs** in Supabase

## Supported Versions

| Version | Supported          |
| ------- | ------------------ |
| 1.x     | :white_check_mark: |
| < 1.0   | :x:                |

