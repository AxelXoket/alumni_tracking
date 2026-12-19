const { announcementModel, CATEGORIES, PRIORITIES } = require('../models/announcement.model');
const HttpError = require('../lib/http-error');
const { validate, aliases } = require('../lib/validate');

const ANNOUNCEMENT_SCHEMA = {
  title: { required: true, min: 2, max: 200 },
  content: { default: '', max: 5000 },
  category: { default: 'general', oneOf: CATEGORIES },
  priority: { oneOf: PRIORITIES, default: 'normal' },
  author: { default: 'Alumni Office', min: 2, max: 100 },
  date: { type: 'date' },
};

function noticeData(input, partial = false) {
  const body = aliases(input, { publicationDate: 'date', publication_date: 'date', publisher_id: 'publisherId' });
  if ('publisherId' in body) throw HttpError.badRequest('The session determines the publisher');
  return validate(body, ANNOUNCEMENT_SCHEMA, { partial });
}

function parseFilters({ category, priority, search } = {}) {
  const filters = {};
  if (category) {
    filters.category = String(category).toLowerCase();
    if (!CATEGORIES.includes(filters.category)) {
      throw HttpError.badRequest(`category filter must be one of: ${CATEGORIES.join(', ')}`);
    }
  }
  if (priority) {
    filters.priority = String(priority).toLowerCase();
    if (!PRIORITIES.includes(filters.priority)) {
      throw HttpError.badRequest(`priority filter must be one of: ${PRIORITIES.join(', ')}`);
    }
  }
  if (search && String(search).trim()) filters.search = String(search).trim();
  return filters;
}

async function listAnnouncements(query, publisherId) {
  return announcementModel.findAll({ ...parseFilters(query), publisherId });
}

async function getAnnouncement(id) {
  const item = await announcementModel.findById(id);
  if (!item) throw HttpError.notFound(`Announcement ${id} not found`);
  return item;
}

async function createAnnouncement(body, publisherId = null) {
  return announcementModel.create({ ...noticeData(body), publisherId });
}

async function replaceAnnouncement(id, body) {
  await getAnnouncement(id);
  return announcementModel.update(id, noticeData(body));
}

async function updateAnnouncement(id, body) {
  await getAnnouncement(id);
  return announcementModel.update(id, noticeData(body, true));
}

async function deleteAnnouncement(id) {
  const item = await getAnnouncement(id);
  await announcementModel.delete(id);
  return item;
}

async function getCategoryCounts() {
  return announcementModel.countByCategory();
}

module.exports = {
  CATEGORIES,
  PRIORITIES,
  listAnnouncements,
  latest: () => announcementModel.latest(),
  getAnnouncement,
  createAnnouncement,
  replaceAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
  getCategoryCounts,
};
