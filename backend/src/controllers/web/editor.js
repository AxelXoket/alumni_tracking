const people = require('../../services/user.service');
const notices = require('../../services/announcement.service');
const jobs = require('../../services/job.service');
const applications = require('../../services/application.service');
const { errorText } = require('../../lib/web');

const areas = {
  users: { noun: 'user', get: people.getUser, create: people.createUser, edit: people.updateUser },
  announcements: { noun: 'announcement', get: notices.getAnnouncement,
    create: notices.createAnnouncement, edit: notices.updateAnnouncement },
  jobs: { noun: 'job', get: jobs.getJob, create: jobs.createJob, edit: jobs.updateJob },
  applications: { noun: 'application', get: applications.getApplication,
    create: applications.createApplication, edit: applications.editApplication },
};

function fields(area, editing, users = [], positions = []) {
  const userSelect = ['userId', 'Account', users.map((user) => [user.id, user.name]), true];
  switch (area) {
    case 'users': return [
      ['name', 'Full name', 'text', true, 120], ['email', 'Email', 'email', true, 255],
      ...editing ? [] : [['role', 'Role', people.ROLES]], ['department', 'Department', 'text', false, 150],
      ['company', 'Company', 'text', false, 150], ['jobTitle', 'Job title', 'text', false, 150],
      ['bio', 'Biography', 'textarea', false, 2000], ['isAlumni', 'Graduate', [['true','Yes'],['false','No']]],
      ['graduationYear', 'Graduation year', 'number'],
    ];
    case 'announcements': return [
      ['title', 'Title', 'text', true, 200], ['date', 'Publication date', 'date'],
      ['author', 'Signature', 'text', false, 100], ['category', 'Category', notices.CATEGORIES],
      ['priority', 'Priority', notices.PRIORITIES], ['content', 'Content', 'textarea', false, 5000],
    ];
    case 'jobs': return [
      ...editing ? [] : [userSelect],
      ['title', 'Job title', 'text', true, 120], ['company', 'Company', 'text', true, 150],
      ['city', 'City', 'text', false, 100], ['location', 'Location', 'text', false, 150],
      ['workMode', 'Work mode', jobs.WORK_MODES], ['employmentType', 'Employment type', jobs.EMPLOYMENT_TYPES],
      ['status', 'Status', jobs.JOB_STATUSES], ['applicationDeadline', 'Apply by', 'date'],
      ['salary', 'Salary', 'text', false, 100], ['contactEmail', 'Contact email', 'email', false, 255],
      ['description', 'Description', 'textarea', false, 5000], ['requirements', 'Requirements', 'textarea', false, 5000],
    ];
    case 'applications': return [
      ...editing ? [] : [['jobPostingId', 'Job', positions.map((job) => [job.id, job.title + ' / ' + job.company]), true]],
      ['coverLetter', 'Cover letter', 'textarea', false, 2000], ['resumeUrl', 'Resume URL', 'url', false, 500],
    ];
  }
}

function editor(area) {
  const { noun, get, create, edit } = areas[area];
  return async (req, res, next) => {
    if (req.method === 'POST' && req.params.id && ['users', 'announcements'].includes(area) &&
        !req.body?._form) return next();
    const { id } = req.params;
    const item = id ? await get(id, { editing: true }) : {};
    let values = { ...item };
    let problem;
    if (req.method === 'POST') {
      try {
        if (id) await edit(id, req.body);
        else if (area === 'announcements') await create(req.body, req.account.id);
        else await create(req.body);
        return res.redirect(303, '/' + area + '?status=' + (id ? 'updated' : 'created'));
      } catch (error) {
        if (![400, 409].includes(error.status)) throw error;
        res.status(error.status);
        problem = errorText(error);
        values = { ...values, ...req.body };
      }
    }
    const users = !id && area === 'jobs' ? res.locals.can.admin ? await people.listUsers() : [req.account] : [];
    const positions = !id && area === 'applications' ? await jobs.listJobs() : [];
    res.render('editor', {
      title: (id ? 'Edit ' : 'New ') + noun, active: area, problem, values,
      controls: fields(area, !!id, users, positions),
    });
  };
}

module.exports = { editor, fields };
