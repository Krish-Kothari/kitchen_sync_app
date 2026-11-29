const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const config = require('./config/env');
const { attachNotificationListeners } = require('./services/notification.service');
const {
  startPoolFinalizerWorker,
  stopPoolFinalizerWorker,
} = require('./workers/poolFinalizer.worker');
const authRoutes = require('./routes/auth.routes');
const kitchenRoutes = require('./routes/kitchen.routes');
const catalogRoutes = require('./routes/catalog.routes');
const poolRoutes = require('./routes/pool.routes');
const deliveryRoutes = require('./routes/delivery.routes');
const analyticsRoutes = require('./routes/analytics.routes');
const wholesalerRoutes = require('./routes/wholesaler.routes');

const app = express();
const server = http.createServer(app);
const io =
  process.env.VERCEL === '1'
    ? null
    : require('./sockets/poolSocket').initPoolSocket(server);
attachNotificationListeners();

app.use(helmet());
app.use(cors({ origin: '*' }));
app.use(express.json({ limit: '2mb' }));
app.use(morgan(config.nodeEnv === 'production' ? 'combined' : 'dev'));

app.get('/api/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'cloud-pool-api',
    realtime: Boolean(io),
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/cron', require('./routes/cron.routes'));
app.use('/api/auth', authRoutes);
app.use('/api/kitchens', kitchenRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/pools', poolRoutes);
app.use('/api/delivery', deliveryRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/wholesaler', wholesalerRoutes);

app.use((err, _req, res, _next) => {
  const statusCode = err.statusCode || 500;
  res.status(statusCode).json({
    error: err.message || 'Internal Server Error',
    ...(err.details && { details: err.details }),
    ...(config.nodeEnv !== 'production' && { stack: err.stack }),
  });
});

if (require.main === module) {
  startPoolFinalizerWorker();
  server.listen(config.port, '0.0.0.0', () => {
    console.log(`[CloudPool API + Socket.io] Listening on http://0.0.0.0:${config.port}`);
  });

  process.on('SIGINT', stopPoolFinalizerWorker);
  process.on('SIGTERM', stopPoolFinalizerWorker);
}

module.exports = app;
module.exports.app = app;
module.exports.server = server;
module.exports.io = io;
