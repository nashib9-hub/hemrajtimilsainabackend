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

// MongoDB Schema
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

// Multer memory storage (supports images & videos)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB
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

// Seed starter items once if collection is empty
async function seedInitialDataIfEmpty() {
  const count = await SectionItem.countDocuments();
  if (count > 0) return;

  await SectionItem.insertMany([
    {
      section: 'about',
      category: 'general',
      tagEn: 'Founder',
      tagNe: 'संस्थापक',
      titleEn: 'Ab Initio Institute of Law',
      titleNe: 'Ab Initio Institute of Law',
      infoEn: 'BA.LL.B. at Gandaki University • +2 in Law at The Times International College • SEE at Shree Jalpeshwory SS',
      infoNe: 'गण्डकी विश्वविद्यालयमा बी.ए.एल.एल.बी. • द टाइम्स इन्टरनेसनल कलेजमा कानुनमा +२ • श्री जल्प्ेश्वरी मा.वि.मा एस.ई.ई.',
      linkUrl: 'https://www.facebook.com/people/Ab-Initio-Institute-of-Law/61575636467426/',
      mediaType: 'none',
      order: 1,
    },
    {
      section: 'activity',
      category: 'institute',
      tagEn: 'Milestone',
      tagNe: 'उपलब्धि',
      titleEn: 'Legal Mentorship & Entrance Guidance',
      titleNe: 'कानुनी मार्गदर्शन र प्रवेश तयारी',
      infoEn: 'Structured legal teaching, constitutional reasoning, and student mentorship in Pokhara.',
      infoNe: 'पोखरामा व्यवस्थित कानुनी शिक्षण, संवैधानिक तर्क र विद्यार्थी मार्गदर्शन।',
      mediaType: 'none',
      order: 1,
    },
    {
      section: 'gallery',
      category: 'institute',
      tagEn: 'Ab Initio Institute',
      tagNe: 'संस्था',
      titleEn: 'B.A. LL.B. Entrance Preparation',
      titleNe: 'बी.ए.एल.एल.बी. प्रवेश तयारी',
      infoEn: 'Naya Bazar, Pokhara',
      infoNe: 'नयाँबजार, पोखरा',
      mediaUrl: 'https://images.unsplash.com/photo-1589829545856-d10d557cf95f?auto=format&fit=crop&w=900&q=80',
      mediaType: 'image',
      order: 1,
    },
  ]);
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

// Admin Create API (supports image & video upload via Cloudinary)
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

// Admin Update API (editable all bilingual fields + optional media replace or remove)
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

// JSON error handler for Multer / CORS / malformed JSON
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
    await seedInitialDataIfEmpty();
    app.listen(PORT, () => console.log(`Server listening on port ${PORT}`));
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err);
    process.exit(1);
  });
