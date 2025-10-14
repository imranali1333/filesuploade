const express = require('express');
const path = require('path');
const fs = require('fs').promises;
const config = require('../config');
const logger = require('../services/logger');
const databaseService = require('../services/database');
const apiRouter = require('../routes/api');
const { HealthController } = require('../controllers');
const {
  securityMiddleware,
  corsMiddleware,
  requestLogger,
  errorLogger,
  compression,
  trustProxy,
  securityHeaders
} = require('../middleware/security');
const { errorHandler, notFoundHandler } = require('../utils/errors');

// Create an Express app for serverless
const app = express();

// Middleware
app.use(trustProxy);
app.use(securityMiddleware);
app.use(securityHeaders);
app.use(corsMiddleware);
app.use(compression());
app.use(requestLogger);

app.use(express.json({
  limit: '10mb',
  verify: (req, res, buf) => {
    try {
      JSON.parse(buf);
    } catch (e) {
      throw new Error('Invalid JSON payload');
    }
  }
}));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Routes
app.get('/health', HealthController.healthCheck);
app.get('/health/detailed', HealthController.detailedHealthCheck);
app.use('/api', apiRouter);

// Serve main HTML
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'index.html'));
});

// Errors
app.use(notFoundHandler);
app.use(errorLogger);
app.use(errorHandler);

// Ensure one-time initialization for DB and directories
let initializePromise;
async function ensureInitialized() {
  if (!initializePromise) {
    initializePromise = (async () => {
      try {
        await fs.mkdir(config.upload.uploadDir, { recursive: true });
      } catch (err) {
        // Ignore if cannot create; subsequent writes will surface errors
        logger.warn('Failed to ensure upload dir', { error: err.message, dir: config.upload.uploadDir });
      }

      // Connect to database and create indexes lazily
      await databaseService.connect();
      // Ensure model is registered before creating indexes
      require('../models/FileUpload');
      try {
        await databaseService.createIndexes();
      } catch (e) {
        // Non-fatal if indexes already exist
        logger.warn('Index creation warning', { error: e.message });
      }
    })();
  }
  return initializePromise;
}

module.exports = async (req, res) => {
  await ensureInitialized();
  return app(req, res);
};
