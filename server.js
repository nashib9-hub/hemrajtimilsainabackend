require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const crypto = require('crypto');
const cloudinary = require('cloudinary').v2;

const app = express();
const PORT = process.env.PORT || 10000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-in-render';
const COOKIE_NAME = 'cms_admin_token';
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_ORIGINS = [
  'https://hemrajtimilsaina.com.np',
  'https://www.hemrajtimilsaina.com.np',
  'https://hemrajtimilsainabackend-1.onrender.com',
];

function getCookieOptions(includeMaxAge = false) {
  const opts = {
    httpOnly: true,
    sameSite: IS_PROD ? 'none' : 'lax',
    secure: IS_PROD,
    path: '/',
  };
  if (includeMaxAge) {
    opts.maxAge = 7 * 24 * 60 * 60 * 1000;
  }
  return opts;
}

// Cloudinary config
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Middleware
app.set('trust proxy', 1);
app.use(
  cors({
    origin(origin, cb) {
      if (!origin || ALLOWED_ORIGINS.includes(origin)) return cb(null, true);
      return cb(new Error('Not allowed by CORS'));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

// MongoDB Schema for dynamic items
const sectionItemSchema = new mongoose.Schema(
  {
    section: {
      type: String,
      enum: ['about', 'activity', 'gallery'],
      required: true,
      index: true,
    },
    category: {
      type: String,
      enum: ['institute', 'teaching', 'portrait', 'general'],
      default: 'general',
    },
    tagEn: { type: String, trim: true, default: '' },
    tagNe: { type: String, trim: true, default: '' },
    titleEn: { type: String, required: true, trim: true },
    titleNe: { type: String, required: true, trim: true },
    infoEn: { type: String, trim: true, default: '' },
    infoNe: { type: String, trim: true, default: '' },
    linkUrl: { type: String, trim: true, default: '' },
    mediaUrl: { type: String, default: '' },
    mediaPublicId: { type: String, default: '' },
    mediaType: {
      type: String,
      enum: ['none', 'image', 'video'],
      default: 'none',
    },
    order: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const SectionItem = mongoose.model('SectionItem', sectionItemSchema);

// MongoDB Schema for visitor inquiries / messages
const inquirySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true },
    subject: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    read: { type: Boolean, default: false },
  },
  { timestamps: true }
);

const Inquiry = mongoose.model('Inquiry', inquirySchema);

// MongoDB Schema for editable site titles, static item overrides, hidden static keys, and contact info
const siteConfigSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'main' },
    contact: {
      email: { type: String, default: 'hemrajtimilsaina85@gmail.com' },
      phone: { type: String, default: '+977 9745602895' },
      tempAddressEn: { type: String, default: 'Pokhara, Kaski, Gandaki Province' },
      tempAddressNe: { type: String, default: 'पोखरा, कास्की, गण्डकी प्रदेश' },
      permAddressEn: { type: String, default: 'Panchadewal Binayak - 1, Achham, Sudurpashchim' },
      permAddressNe: { type: String, default: 'पञ्चदेवल विनायक - १, अछाम, सुदूरपश्चिम' },
      plus2CollegeEn: { type: String, default: 'The Times International College, Dillibazar, Kathmandu' },
      plus2CollegeNe: { type: String, default: 'द टाइम्स इन्टरनेसनल कलेज, डिल्लीबजार, काठमाडौँ' },
      facebookUrl: { type: String, default: 'https://www.facebook.com/profile.php?id=61552085494224' },
      tiktokUrl: { type: String, default: 'https://www.tiktok.com/@htiimilsaina?_r=1&_t=ZS-9Bsf25twWIv' },
      instituteUrl: { type: String, default: 'https://www.facebook.com/people/Ab-Initio-Institute-of-Law/61575636467426/' },
    },
    translations: {
      en: { type: mongoose.Schema.Types.Mixed, default: {} },
      ne: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
    hiddenStaticKeys: { type: [String], default: [] },
    staticMediaOverrides: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

const SiteConfig = mongoose.model('SiteConfig', siteConfigSchema);

// Multer memory storage (supports images & videos)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/');
    if (!ok) return cb(new Error('Only image and video files are allowed.'));
    cb(null, true);
  },
});

function uploadBufferToCloudinary(file) {
  return new Promise((resolve, reject) => {
    const isVideo = file.mimetype.startsWith('video/');
    const resourceType = isVideo ? 'video' : 'image';

    const stream = cloudinary.uploader.upload_stream(
      {
        folder: 'hemraj_portfolio',
        resource_type: resourceType,
      },
      (error, result) => {
        if (error) return reject(error);
        resolve({
          url: result.secure_url,
          publicId: result.public_id,
          mediaType: resourceType,
        });
      }
    );
    stream.end(file.buffer);
  });
}

async function deleteFromCloudinary(publicId, mediaType) {
  if (!publicId || !mediaType || mediaType === 'none') return;
  try {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: mediaType === 'video' ? 'video' : 'image',
    });
  } catch (err) {
    console.error('Cloudinary delete warning:', err.message);
  }
}

function timingSafeEqualStr(a = '', b = '') {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Auth Middleware
function requireAdmin(req, res, next) {
  const token = req.cookies[COOKIE_NAME];
  if (!token) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    if (payload.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    req.admin = payload;
    next();
  } catch {
    return res.status(401).json({ error: 'Session expired' });
  }
}

async function getOrCreateConfig() {
  let cfg = await SiteConfig.findOne({ key: 'main' });
  if (!cfg) {
    cfg = await SiteConfig.create({ key: 'main' });
  }
  return cfg;
}

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    dbState: mongoose.connection.readyState,
    envConfigured: Boolean(process.env.ADMIN_ID && process.env.ADMIN_PASSWORD),
  });
});

// Auth Routes
app.post('/api/auth/login', (req, res) => {
  const { adminId, password } = req.body || {};
  const envId = process.env.ADMIN_ID || '';
  const envPass = process.env.ADMIN_PASSWORD || '';

  if (!envId || !envPass) {
    return res.status(500).json({ error: 'ADMIN_ID / ADMIN_PASSWORD not configured on Render.' });
  }

  if (!timingSafeEqualStr(adminId, envId) || !timingSafeEqualStr(password, envPass)) {
    return res.status(401).json({ error: 'Invalid Admin ID or Password.' });
  }

  const profile = {
    id: envId,
    name: process.env.ADMIN_NAME || 'Hemraj Timalsaina',
    role: 'admin',
    title: process.env.ADMIN_ROLE || 'Administrator',
  };

  const token = jwt.sign(profile, JWT_SECRET, { expiresIn: '7d' });

  res.cookie(COOKIE_NAME, token, getCookieOptions(true));
  res.json({ authenticated: true, admin: profile });
});

app.post('/api/auth/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME, getCookieOptions(false));
  res.json({ authenticated: false });
});

app.get('/api/auth/me', (req, res) => {
  const token = req.cookies[COOKIE_NAME];
  if (!token) return res.json({ authenticated: false, admin: null });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    return res.json({
      authenticated: true,
      admin: {
        id: payload.id,
        name: payload.name,
        role: payload.role,
        title: payload.title,
      },
    });
  } catch {
    return res.json({ authenticated: false, admin: null });
  }
});

// Visitor Inquiry Routes
app.post('/api/inquiries', async (req, res) => {
  try {
    const { name, email, subject, message } = req.body || {};
    if (!name?.trim() || !email?.trim() || !subject?.trim() || !message?.trim()) {
      return res.status(400).json({ error: 'All fields are required.' });
    }

    const inquiry = await Inquiry.create({
      name: name.trim(),
      email: email.trim(),
      subject: subject.trim(),
      message: message.trim(),
    });
    res.status(201).json({ inquiry });
  } catch (err) {
    console.error('Inquiry create error:', err);
    res.status(500).json({ error: 'Failed to save message.' });
  }
});

app.get('/api/inquiries', requireAdmin, async (req, res) => {
  try {
    const inquiries = await Inquiry.find().sort({ createdAt: -1 }).lean();
    res.json({ inquiries });
  } catch (err) {
    console.error('Inquiry list error:', err);
    res.status(500).json({ error: 'Failed to load messages.' });
  }
});

app.delete('/api/inquiries/:id', requireAdmin, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid message ID.' });
    }
    const deleted = await Inquiry.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Message not found.' });
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    console.error('Inquiry delete error:', err);
    res.status(500).json({ error: 'Failed to delete message.' });
  }
});

// Public Site Config Read API
app.get('/api/config', async (req, res) => {
  try {
    const config = await getOrCreateConfig();
    res.json({ config });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load site configuration.' });
  }
});

// Admin Site Config Update API (titles, bilingual text, contact, hidden static keys, media overrides)
app.put('/api/config', requireAdmin, async (req, res) => {
  try {
    const config = await getOrCreateConfig();
    const { contact, translations, hiddenStaticKeys, staticMediaOverrides } = req.body || {};

    if (contact && typeof contact === 'object') {
      config.contact = {
        ...(config.contact?.toObject ? config.contact.toObject() : config.contact || {}),
        ...contact,
      };
    }

    if (translations && typeof translations === 'object') {
      const currentEn = config.translations?.en || {};
      const currentNe = config.translations?.ne || {};
      config.translations = {
        en: { ...currentEn, ...(translations.en || {}) },
        ne: { ...currentNe, ...(translations.ne || {}) },
      };
      config.markModified('translations');
    }

    if (Array.isArray(hiddenStaticKeys)) {
      config.hiddenStaticKeys = [...new Set(hiddenStaticKeys.map(String))];
    }

    if (staticMediaOverrides && typeof staticMediaOverrides === 'object') {
      config.staticMediaOverrides = {
        ...(config.staticMediaOverrides || {}),
        ...staticMediaOverrides,
      };
      config.markModified('staticMediaOverrides');
    }

    await config.save();
    res.json({ config });
  } catch (err) {
    console.error('Config update error:', err);
    res.status(500).json({ error: 'Failed to update site configuration.' });
  }
});

// Admin Static Media Upload API
app.post('/api/config/static-media/:key', requireAdmin, upload.single('media'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No media file uploaded.' });
    const key = String(req.params.key || '').trim();
    if (!key) return res.status(400).json({ error: 'Invalid static key.' });

    const config = await getOrCreateConfig();
    const overrides = { ...(config.staticMediaOverrides || {}) };
    const existing = overrides[key];
    if (existing?.publicId) {
      await deleteFromCloudinary(existing.publicId, existing.mediaType);
    }

    const uploaded = await uploadBufferToCloudinary(req.file);
    overrides[key] = uploaded;
    config.staticMediaOverrides = overrides;
    config.markModified('staticMediaOverrides');
    await config.save();

    res.json({ key, media: uploaded, config });
  } catch (err) {
    console.error('Static media upload error:', err);
    res.status(500).json({ error: err.message || 'Failed to upload static media.' });
  }
});

// Public Read API
app.get('/api/items', async (req, res) => {
  try {
    const filter = {};
    if (req.query.section && ['about', 'activity', 'gallery'].includes(req.query.section)) {
      filter.section = req.query.section;
    }
    const items = await SectionItem.find(filter).sort({ order: 1, createdAt: -1 });
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load items.' });
  }
});

// Admin Create API
app.post('/api/items', requireAdmin, upload.single('media'), async (req, res) => {
  try {
    const {
      section,
      category,
      tagEn,
      tagNe,
      titleEn,
      titleNe,
      infoEn,
      infoNe,
      linkUrl,
      order,
    } = req.body;

    if (!['about', 'activity', 'gallery'].includes(section)) {
      return res.status(400).json({ error: 'Invalid section.' });
    }
    if (!titleEn?.trim() || !titleNe?.trim()) {
      return res.status(400).json({ error: 'Both English and Nepali titles are required.' });
    }

    let mediaUrl = '';
    let mediaPublicId = '';
    let mediaType = 'none';

    if (req.file) {
      const uploaded = await uploadBufferToCloudinary(req.file);
      mediaUrl = uploaded.url;
      mediaPublicId = uploaded.publicId;
      mediaType = uploaded.mediaType;
    }

    const item = await SectionItem.create({
      section,
      category: ['institute', 'teaching', 'portrait', 'general'].includes(category) ? category : 'general',
      tagEn: tagEn || '',
      tagNe: tagNe || '',
      titleEn: titleEn.trim(),
      titleNe: titleNe.trim(),
      infoEn: infoEn || '',
      infoNe: infoNe || '',
      linkUrl: linkUrl || '',
      mediaUrl,
      mediaPublicId,
      mediaType,
      order: Number(order) || 0,
    });

    res.status(201).json({ item });
  } catch (err) {
    console.error('Create error:', err);
    res.status(500).json({ error: err.message || 'Failed to create item.' });
  }
});

// Admin Update API
app.put('/api/items/:id', requireAdmin, upload.single('media'), async (req, res) => {
  try {
    const item = await SectionItem.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Item not found.' });

    const {
      section,
      category,
      tagEn,
      tagNe,
      titleEn,
      titleNe,
      infoEn,
      infoNe,
      linkUrl,
      order,
      removeMedia,
    } = req.body;

    if (section && ['about', 'activity', 'gallery'].includes(section)) {
      item.section = section;
    }
    if (category && ['institute', 'teaching', 'portrait', 'general'].includes(category)) {
      item.category = category;
    }
    if (tagEn !== undefined) item.tagEn = tagEn;
    if (tagNe !== undefined) item.tagNe = tagNe;
    if (titleEn !== undefined && titleEn.trim()) item.titleEn = titleEn.trim();
    if (titleNe !== undefined && titleNe.trim()) item.titleNe = titleNe.trim();
    if (infoEn !== undefined) item.infoEn = infoEn;
    if (infoNe !== undefined) item.infoNe = infoNe;
    if (linkUrl !== undefined) item.linkUrl = linkUrl;
    if (order !== undefined) item.order = Number(order) || 0;

    if (req.file) {
      await deleteFromCloudinary(item.mediaPublicId, item.mediaType);
      const uploaded = await uploadBufferToCloudinary(req.file);
      item.mediaUrl = uploaded.url;
      item.mediaPublicId = uploaded.publicId;
      item.mediaType = uploaded.mediaType;
    } else if (removeMedia === 'true') {
      await deleteFromCloudinary(item.mediaPublicId, item.mediaType);
      item.mediaUrl = '';
      item.mediaPublicId = '';
      item.mediaType = 'none';
    }

    await item.save();
    res.json({ item });
  } catch (err) {
    console.error('Update error:', err);
    res.status(500).json({ error: err.message || 'Failed to update item.' });
  }
});

// Admin Delete API
app.delete('/api/items/:id', requireAdmin, async (req, res) => {
  try {
    const item = await SectionItem.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Item not found.' });

    await deleteFromCloudinary(item.mediaPublicId, item.mediaType);
    await item.deleteOne();

    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete item.' });
  }
});

// Ensure unknown /api/* routes return JSON, never index.html
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

// JSON error handler
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: `Upload error: ${err.message}` });
  }
  if (err && req.originalUrl.startsWith('/api')) {
    return res.status(err.status || 400).json({ error: err.message || 'Request failed.' });
  }
  next(err);
});

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

if (!process.env.MONGODB_URI) {
  console.error('Missing MONGODB_URI environment variable.');
  process.exit(1);
}

mongoose
  .connect(process.env.MONGODB_URI)
  .then(async () => {
    console.log('Connected to MongoDB');
    await getOrCreateConfig();
    app.listen(PORT, () => console.log(`Server listening on port ${PORT}`));
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err);
    process.exit(1);
  });
