import {
  clearSessionCookieHeader,
  createSessionToken,
  getEnvOrThrow,
  getSessionCookieHeader,
  getSessionTokenFromRequest,
  isSecureRequest,
  verifySessionToken
} from './lib/auth.js';
import {
  normalizeBlogPosts,
  normalizeProjects,
  serializeBlogPosts,
  serializeProjects
} from './lib/content.js';

import {
  corsForRequest,
  handlePreflight,
  json,
  readJson
} from './lib/http.js';
import {
  putBinaryContent,
  putContent
} from './lib/github.js';

const ALLOWED_UPLOAD_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov'
};

const EXT_TO_MIME = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime'
};

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const sanitizeSegment = (value) => String(value || '')
  .toLowerCase()
  .replace(/[^a-z0-9-_]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 48);

const sanitizeFileStem = (value) => {
  const stem = sanitizeSegment(value);
  return stem || 'image';
};

const normalizeImageFolder = (value) => {
  const raw = String(value || 'gallery').replace(/\\/g, '/').trim();
  const pieces = raw.split('/').map(sanitizeSegment).filter(Boolean);
  return pieces.length ? pieces.join('/') : 'gallery';
};

const extFromName = (name) => {
  const match = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  return match?.[1] || '';
};

const buildUploadPath = ({ folder, originalName, mimeType, requestedBase }) => {
  const normalizedFolder = normalizeImageFolder(folder);
  const safeBase = sanitizeFileStem(requestedBase || originalName || 'image');
  const mimeExt = ALLOWED_UPLOAD_TYPES[mimeType] || '';
  const nameExt = extFromName(originalName);
  const extension = mimeExt || nameExt || 'jpg';
  return `${normalizedFolder}/${safeBase}-${Date.now()}.${extension}`;
};

const withCors = (request, env, response) => {
  const cors = corsForRequest(request, env);
  const headers = new Headers(response.headers);
  Object.entries(cors.headers).forEach(([key, value]) => {
    headers.set(key, value);
  });

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
};

const assertMethod = (request, methods) => {
  if (methods.includes(request.method)) return null;
  return json({ error: 'Method not allowed' }, 405, {
    Allow: methods.join(', ')
  });
};

const isAuthenticatedRequest = async (request, env) => {
  const token = getSessionTokenFromRequest(request);
  if (!token) return false;
  const secret = getEnvOrThrow(env, 'ADMIN_SESSION_SECRET');
  return verifySessionToken(secret, token);
};

const login = async (request, env) => {
  const methodError = assertMethod(request, ['POST']);
  if (methodError) return methodError;

  const body = await readJson(request);
  const password = String(body.password || '').trim();
  const adminPassword = getEnvOrThrow(env, 'ADMIN_PASSWORD');

  if (!password || password !== adminPassword) {
    return json({ error: 'Invalid password' }, 401);
  }

  const token = await createSessionToken(getEnvOrThrow(env, 'ADMIN_SESSION_SECRET'));
  const secure = isSecureRequest(request);
  return json(
    { authenticated: true, token },
    200,
    { 'Set-Cookie': getSessionCookieHeader(token, secure) }
  );
};

const session = async (request, env) => {
  const methodError = assertMethod(request, ['GET']);
  if (methodError) return methodError;

  const token = getSessionTokenFromRequest(request);
  if (!token) return json({ authenticated: false }, 200);

  const authenticated = await verifySessionToken(getEnvOrThrow(env, 'ADMIN_SESSION_SECRET'), token);
  return json(authenticated ? { authenticated: true, token } : { authenticated: false }, 200);
};

const logout = async (request, env) => {
  const methodError = assertMethod(request, ['POST']);
  if (methodError) return methodError;

  return json(
    { authenticated: false, message: 'Signed out' },
    200,
    { 'Set-Cookie': clearSessionCookieHeader(isSecureRequest(request)) }
  );
};

const publish = async (request, env) => {
  const methodError = assertMethod(request, ['POST']);
  if (methodError) return methodError;

  if (!await isAuthenticatedRequest(request, env)) {
    return json({ error: 'Authentication required' }, 401);
  }

  const body = await readJson(request);
  const updatedFiles = [];
  let normalizedProjects = null;

  if (body.projects || body.gallery) {
    normalizedProjects = normalizeProjects(body.projects || body.gallery);
    await putContent(env, 'gallery/projects.json', serializeProjects(normalizedProjects), 'Update gallery projects from /admin');
    updatedFiles.push('gallery/projects.json');
  }

  if (body.blog && Array.isArray(body.blog) && body.blog.length > 0) {
    const normalizedBlog = normalizeBlogPosts(body.blog);
    await putContent(env, 'blog/posts.js', serializeBlogPosts(normalizedBlog), 'Update blog posts from /admin');
    updatedFiles.push('blog/posts.js');
  }

  const message = updatedFiles.length
    ? `Published changes to ${updatedFiles.join(', ')}.`
    : 'No content received to publish.';

  return json({ message, ...(normalizedProjects ? { projects: normalizedProjects } : {}) }, 200);
};

const upload = async (request, env) => {
  const methodError = assertMethod(request, ['POST']);
  if (methodError) return methodError;

  if (!await isAuthenticatedRequest(request, env)) {
    return json({ error: 'Authentication required' }, 401);
  }

  const form = await request.formData();
  const file = form.get('file');

  if (!(file instanceof File)) {
    return json({ error: 'Missing file upload' }, 400);
  }

  let mimeType = String(file.type || '').toLowerCase();
  const fileExt = extFromName(file.name);
  if (!ALLOWED_UPLOAD_TYPES[mimeType] && EXT_TO_MIME[fileExt]) {
    mimeType = EXT_TO_MIME[fileExt];
  }

  if (!ALLOWED_UPLOAD_TYPES[mimeType]) {
    return json({ error: 'Unsupported file type. Allowed: JPEG, PNG, WebP, GIF, MP4, WebM, MOV.' }, 415);
  }

  const maxBytes = Number(env.MAX_UPLOAD_BYTES || MAX_UPLOAD_BYTES) || MAX_UPLOAD_BYTES;
  if (file.size > maxBytes) {
    return json({ error: `File too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Max ${Math.floor(maxBytes / (1024 * 1024))} MB.` }, 413);
  }

  const folder = String(form.get('folder') || 'gallery');
  const basename = String(form.get('basename') || 'media');
  const path = buildUploadPath({
    folder,
    originalName: file.name,
    mimeType,
    requestedBase: basename
  });

  const bytes = new Uint8Array(await file.arrayBuffer());
  await putBinaryContent(env, path, bytes, `Upload media asset ${path} from /admin`);

  return json({
    message: 'Uploaded media asset.',
    path,
    mimeType,
    size: file.size
  }, 200);
};

const route = async (request, env) => {
  const path = new URL(request.url).pathname;

  if (request.method === 'OPTIONS') {
    return handlePreflight(request, env);
  }

  const cors = corsForRequest(request, env);
  if (!cors.allowed) {
    return json({ error: 'Origin not allowed' }, 403);
  }

  if (path === '/api/admin/login') return withCors(request, env, await login(request, env));
  if (path === '/api/admin/session') return withCors(request, env, await session(request, env));
  if (path === '/api/admin/logout') return withCors(request, env, await logout(request, env));
  if (path === '/api/admin/publish') return withCors(request, env, await publish(request, env));
  if (path === '/api/admin/upload') return withCors(request, env, await upload(request, env));

  return withCors(request, env, json({ error: 'Not found' }, 404));
};

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected server error';
      return withCors(request, env, json({ error: message }, 400));
    }
  }
};
