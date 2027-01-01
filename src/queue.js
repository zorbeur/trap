const { Queue } = require('bullmq');
const { connection } = require('./redis');

const EMAIL_QUEUE_NAME = 'timequant_email_queue';

const emailQueue = new Queue(EMAIL_QUEUE_NAME, {
  connection,
  defaultJobOptions: {
    attempts: parseInt(process.env.MAILER_MAX_ATTEMPTS || '5', 10),
    backoff: {
      type: 'exponential',
      delay: parseInt(process.env.MAILER_RETRY_DELAY_MS || '60000', 10),
    },
    removeOnComplete: true,
    removeOnFail: { age: 7 * 24 * 3600, count: 1000 }, // dead letters, bounded: they carry attachments
  },
});

module.exports = { emailQueue, EMAIL_QUEUE_NAME };
