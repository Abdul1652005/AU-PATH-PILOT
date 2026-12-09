const path = require('path');
const envPath = path.join(__dirname, '.env');
try {
  const dotenv = require('dotenv');
  const result = dotenv.config({ path: envPath, quiet: true });
  if (result.error && result.error.code !== 'ENOENT') {
    console.error('Unable to load backend environment file:', result.error.code || result.error.message);
  }
} catch (error) {
  console.error('Unable to initialize backend environment loading:', error.code || error.name);
}
const geminiEnabled = !/^(0|false|off|no)$/i.test(String(process.env.GEMINI_ENABLED ?? 'true'));
const geminiConfigured = Boolean(String(process.env.GEMINI_API_KEY || '').trim());
console.info(`[config] ai_provider=gemini enabled=${geminiEnabled} configured=${geminiConfigured}`);

const express = require('express');
const session = require('express-session');
require('./db/database');

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(session({ secret: 'au-path-pilot-dev-secret', resave: false, saveUninitialized: false, cookie: { httpOnly: true, sameSite: 'lax' } }));
app.use('/api', require('./routes/api'));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'splash.html')));
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Academic running at http://localhost:${PORT}`));
