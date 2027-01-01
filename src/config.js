require('dotenv').config();

// Secrets have no default: this repository is public.
const missing = ['TQ_EMAIL_SERVICE_API_KEY', 'ADMIN_PASSWORD'].filter((n) => !process.env[n]);
// An empty MySQL password is legitimate, but it has to be stated.
if (process.env.MYSQL_PASSWORD === undefined) missing.push('MYSQL_PASSWORD');
if (missing.length) {
  throw new Error(`Missing environment variables: ${missing.join(', ')} (see .env.example)`);
}

module.exports = {
  port: process.env.PORT || 3000,
  redisUrl: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  emailServiceApiKey: process.env.TQ_EMAIL_SERVICE_API_KEY,
  senderDefault: process.env.TQ_EMAIL_SENDER_DEFAULT || 'TimeQuant Platform <notifications@timequant.org>',
  smtp: {
    host: process.env.SMTP_HOST || 'localhost',
    port: parseInt(process.env.SMTP_PORT || '1025', 10),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
  }
};
