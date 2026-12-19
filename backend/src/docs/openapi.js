/**
 * OpenAPI 3.0 description of the JSON API, served at /api/openapi.json and
 * rendered by Swagger UI at /api/docs. Kept as a plain object so the whole
 * contract lives in one place instead of being scattered across comments.
 */

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });

const json = (schema) => ({ content: { 'application/json': { schema } } });

const errorResponse = (description) => ({ description, ...json(ref('Error')) });

const ok = (description, schema) => ({ description, ...json(schema) });

// list endpoints return a plain JSON array and the size in X-Total-Count
const listOk = (description, itemSchema) => ({
  description,
  headers: { 'X-Total-Count': { description: 'Number of items in the list', schema: { type: 'integer' } } },
  ...json({ type: 'array', items: itemSchema }),
});

const idParam = (description) => ({
  name: 'id',
  in: 'path',
  required: true,
  description,
  schema: { type: 'string', format: 'uuid' },
});

const query = (name, schema, description) => ({ name, in: 'query', schema, description });

/**
 * Builds the standard list/create + get/put/patch/delete paths of a resource.
 * `conflict` adds a 409 response to the write operations.
 */
function crudPaths({ path, tag, noun, schema, inputSchema, createSchema = inputSchema, patchSchema, filters = [], conflict }) {
  const writeErrors = {
    400: errorResponse('Validation failed'),
    ...(conflict ? { 409: errorResponse(conflict) } : {}),
  };
  const itemErrors = { 400: errorResponse('Invalid identifier or body'), 404: errorResponse(`${noun} not found`) };

  return {
    [path]: {
      get: {
        tags: [tag],
        summary: `List ${noun.toLowerCase()}s`,
        parameters: filters,
        responses: { 200: listOk(`${noun} list`, ref(schema)), 400: errorResponse('Invalid filter') },
      },
      post: {
        tags: [tag],
        summary: `Create a ${noun.toLowerCase()}`,
        requestBody: { required: true, ...json(ref(createSchema)) },
        responses: { 201: ok(`${noun} created`, ref(schema)), ...writeErrors },
      },
    },
    [`${path}/{id}`]: {
      parameters: [idParam(`${noun} UUID`)],
      get: {
        tags: [tag],
        summary: `Get a ${noun.toLowerCase()}`,
        responses: { 200: ok(noun, ref(schema)), ...itemErrors },
      },
      put: {
        tags: [tag],
        summary: `Replace a ${noun.toLowerCase()} (all required fields must be sent)`,
        requestBody: { required: true, ...json(ref(inputSchema)) },
        responses: { 200: ok(`Updated ${noun.toLowerCase()}`, ref(schema)), ...writeErrors, ...itemErrors },
      },
      patch: {
        tags: [tag],
        summary: `Update selected ${noun.toLowerCase()} fields`,
        requestBody: { required: true, ...json(ref(patchSchema)) },
        responses: { 200: ok(`Updated ${noun.toLowerCase()}`, ref(schema)), ...writeErrors, ...itemErrors },
      },
      delete: {
        tags: [tag],
        summary: `Delete a ${noun.toLowerCase()}`,
        responses: { 200: ok('Deleted', ref('Deleted')), ...itemErrors },
      },
    },
  };
}

const timestamps = {
  createdAt: { type: 'string', format: 'date-time' },
  updatedAt: { type: 'string', format: 'date-time' },
};

const { ROLES } = require('../services/user.service');
const { WORK_MODES, EMPLOYMENT_TYPES, JOB_STATUSES } = require('../models/job-posting.model');
const { STATUSES } = require('../models/application.model');
const { CATEGORIES, PRIORITIES } = require('../models/announcement.model');

const userFields = {
  name: { type: 'string', minLength: 2, maxLength: 120, example: 'Zeynep Arslan' },
  email: { type: 'string', format: 'email', example: 'zeynep.arslan@alumni.example.edu' },
  role: { type: 'string', enum: ROLES, default: 'alumni' },
  company: { type: 'string', maxLength: 150, nullable: true },
  jobTitle: { type: 'string', maxLength: 150, nullable: true },
  bio: { type: 'string', maxLength: 2000, nullable: true },
  isAlumni: { type: 'boolean' }, avatarUrl: { type: 'string', format: 'uri', nullable: true, readOnly: true },
  department: { type: 'string', maxLength: 150, nullable: true, example: 'Computer Engineering' },
  graduationYear: { type: 'integer', minimum: 1950, maximum: 2100, nullable: true, example: 2021 },
};

const announcementFields = {
  title: { type: 'string', minLength: 2, maxLength: 200, example: 'Career fair on 12 March' },
  content: { type: 'string', default: '', maxLength: 5000, example: 'More than 40 companies will join the fair in the main hall.' },
  category: { type: 'string', enum: CATEGORIES, example: 'career' },
  priority: { type: 'string', enum: PRIORITIES, default: 'normal' },
  date: { type: 'string', format: 'date' },
  author: { type: 'string', minLength: 2, maxLength: 100, example: 'Career Center' },
};

const jobFields = {
  title: { type: 'string', minLength: 1, maxLength: 120, example: 'Junior Backend Developer' },
  company: { type: 'string', minLength: 1, maxLength: 150, example: 'Anatolia Fintech' },
  city: { type: 'string', maxLength: 100, nullable: true },
  requirements: { type: 'string', maxLength: 5000, nullable: true },
  salary: { type: 'string', maxLength: 100, nullable: true },
  contactEmail: { type: 'string', format: 'email', nullable: true },
  applicationDeadline: { type: 'string', format: 'date', nullable: true },
  status: { type: 'string', enum: JOB_STATUSES, default: 'active' },
  location: { type: 'string', maxLength: 150, nullable: true, example: 'Istanbul' },
  workMode: { type: 'string', enum: WORK_MODES, default: 'onsite' },
  employmentType: { type: 'string', enum: EMPLOYMENT_TYPES, default: 'full_time' },
  description: { type: 'string', maxLength: 5000, nullable: true },
};

const { role: membershipRole, ...profileFields } = userFields;
const summary = (props) => ({ type: 'object', properties: props });

const conflictResponse = {
  description: 'The user has already applied for this job posting',
  ...json(ref('AlreadyApplied')),
};

const applicationFields = {
  status: { type: 'string', enum: STATUSES },
  coverLetter: { type: 'string', maxLength: 2000, nullable: true },
  coverNote: { type: 'string', description: 'Alias for coverLetter', nullable: true },
  resumeUrl: { type: 'string', format: 'uri', maxLength: 500, nullable: true },
};

function relatedPaths(base, source, createSchema) {
  const [collection, detail] = Object.values(source);
  const parentName = base.startsWith('/api/users/') ? 'userId' : 'jobId';
  const childPath = base.replace('{id}', '{' + parentName + '}') + '/{id}';
  const params = (path) => [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ ...idParam(name + ' UUID'), name }));
  const nested = (op) => ({ ...op, responses: { ...op.responses, 404: errorResponse('Missing parent') } });
  return {
    [base]: {
      parameters: params(base), get: nested(collection.get),
      post: { ...nested(collection.post), requestBody: { required: true, ...json(ref(createSchema)) } },
    },
    [childPath]: {
      parameters: params(childPath), get: nested(detail.get), put: nested(detail.put),
      patch: nested(detail.patch), delete: nested(detail.delete),
    },
  };
}

const applications = crudPaths({
  path: '/api/applications', tag: 'Applications', noun: 'Application', schema: 'Application',
  inputSchema: 'ApplicationEdit', createSchema: 'ApplicationInput', patchSchema: 'ApplicationPatch',
  filters: [query('status', applicationFields.status), ...['userId', 'jobPostingId'].map((name) =>
    query(name, { type: 'string', format: 'uuid' }))],
});
applications['/api/applications'].post.responses[409] = conflictResponse;

const document = {
  openapi: '3.0.3',
  info: {
    title: 'Alumni Tracking System API',
    version: '0.6.0',
    description:
      'REST API of the Alumni Tracking System course project. List endpoints return plain JSON arrays (size in the `X-Total-Count` header) and single resources return plain objects. Errors use `{ error, message, details? }`.',
  },
  servers: [{ url: '/', description: 'Current host' }],
  tags: [
    { name: 'System', description: 'Health check and utility endpoints' },
    { name: 'Users', description: 'User management' },
    { name: 'Announcements', description: 'Notice board for alumni and students' },
    { name: 'Jobs', description: 'Job postings (users 1 ──< N job_postings)' },
    { name: 'Applications', description: 'Applications (users N >──< M job_postings)' },
  ],
  paths: {
    '/api/health': {
      get: {
        tags: ['System'],
        summary: 'Health check',
        responses: { 200: ok('Service health', ref('Health')), 503: ok('Database unavailable', ref('Health')) },
      },
    },
    '/hello/{name}': {
      get: {
        tags: ['System'],
        summary: 'Personal greeting',
        parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string', maxLength: 50 } }],
        responses: {
          200: ok('Greeting', { type: 'object', properties: { name: { type: 'string' }, message: { type: 'string' } } }),
          400: errorResponse('Name too long'),
        },
      },
    },
    '/sum/{number1}/{number2}': {
      get: {
        tags: ['System'],
        summary: 'Add two numbers',
        parameters: [
          { name: 'number1', in: 'path', required: true, schema: { type: 'number' }, example: 15 },
          { name: 'number2', in: 'path', required: true, schema: { type: 'number' }, example: 27 },
        ],
        responses: {
          200: ok('Sum result', {
            type: 'object',
            properties: {
              operation: { type: 'string', example: 'sum' },
              number1: { type: 'number' },
              number2: { type: 'number' },
              result: { type: 'number', example: 42 },
            },
          }),
          400: errorResponse('One of the operands is not a number'),
        },
      },
    },
    ...crudPaths({
      path: '/api/users',
      tag: 'Users',
      noun: 'User',
      schema: 'User',
      inputSchema: 'UserInput', createSchema: 'UserCreate',
      patchSchema: 'UserPatch',
      conflict: 'Email already in use',
      filters: [
        query('role', { type: 'string', enum: ROLES }),
        query('search', { type: 'string' }, 'Matches name or email'),
      ],
    }),
    ...crudPaths({
      path: '/api/announcements',
      tag: 'Announcements',
      noun: 'Announcement',
      schema: 'Announcement',
      inputSchema: 'AnnouncementInput',
      patchSchema: 'AnnouncementPatch',
      filters: [
        query('category', { type: 'string', enum: CATEGORIES }),
        query('priority', { type: 'string', enum: PRIORITIES }),
        query('search', { type: 'string' }, 'Matches title, content or author'),
      ],
    }),
    ...crudPaths({
      path: '/api/jobs',
      tag: 'Jobs',
      noun: 'Job posting',
      schema: 'JobPosting',
      inputSchema: 'JobInput',
      createSchema: 'JobCreateInput',
      patchSchema: 'JobPatch',
      filters: [
        query('userId', { type: 'string', format: 'uuid' }, 'Only jobs posted by this user'),
        ...['company', 'city', 'jobType', 'employmentType', 'status'].map((field) => query(field, { type: 'string' })),
        query('workMode', { type: 'string', enum: WORK_MODES }),
        query('search', { type: 'string' }, 'Matches title, company or location'),
      ],
    }),
    ...applications,
  },
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      sessionCookie: { type: 'apiKey', in: 'cookie', name: 'alumni_session' },
    },
    schemas: {
      Error: {
        type: 'object',
        properties: {
          error: { type: 'string', example: 'Bad Request', description: 'HTTP reason phrase' },
          message: { type: 'string', example: 'Validation failed' },
          status: { type: 'integer', example: 400 }, reason: { type: 'string' },
          method: { type: 'string', example: 'POST' }, path: { type: 'string', example: '/api/jobs' },
          timestamp: { type: 'string', format: 'date-time' }, requestId: { type: 'string' },
          details: {
            type: 'array',
            items: { type: 'object', properties: { field: { type: 'string' }, message: { type: 'string' } } },
          },
        },
      },
      Deleted: {
        type: 'object',
        properties: { id: { type: 'string', format: 'uuid' }, deleted: { type: 'boolean', example: true } },
      },
      Health: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['ok', 'degraded'] },
          service: { type: 'string' },
          environment: { type: 'string' },
          uptime: { type: 'object', properties: { seconds: { type: 'integer' }, readable: { type: 'string' } } },
          timestamp: { type: 'string', format: 'date-time' },
          runtime: { type: 'object' },
          database: { type: 'object', properties: { connected: { type: 'boolean' } } },
        },
      },
      User: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, ...userFields, emailVerified: { type: 'boolean' }, jobs: { type: 'array', items: ref('JobPosting') }, ...timestamps } },
      UserCreate: { type: 'object', required: ['name', 'email'], properties: userFields },
      UserInput: { type: 'object', required: ['name', 'email'], properties: profileFields },
      UserPatch: { type: 'object', properties: profileFields, minProperties: 1 },
      Announcement: {
        type: 'object',
        properties: { id: { type: 'string', format: 'uuid' }, ...announcementFields, publisherId: { type: 'string', format: 'uuid', nullable: true }, ...timestamps },
      },
      AnnouncementInput: {
        type: 'object',
        required: ['title'],
        properties: announcementFields,
      },
      AnnouncementPatch: { type: 'object', properties: announcementFields, minProperties: 1 },
      JobPosting: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          userId: { type: 'string', format: 'uuid' },
          ...jobFields,
          applicationCount: { type: 'integer' },
          postedBy: summary({ id: { type: 'string', format: 'uuid' }, name: { type: 'string' } }),
          ...timestamps,
        },
      },
      JobInput: { type: 'object', required: ['title', 'company'], properties: jobFields },
      JobCreateInput: {
        type: 'object',
        required: ['title', 'company'],
        properties: { userId: { type: 'string', format: 'uuid', description: 'Poster' }, ...jobFields },
      },
      JobPatch: { type: 'object', properties: jobFields, minProperties: 1 },
      Application: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          userId: { type: 'string', format: 'uuid' },
          jobPostingId: { type: 'string', format: 'uuid' },
          status: { type: 'string', enum: STATUSES },
          ...applicationFields,
          appliedAt: { type: 'string', format: 'date-time' },
          candidate: summary({ id: { type: 'string' }, name: { type: 'string' } }),
          job: summary({ id: { type: 'string' }, title: { type: 'string' }, company: { type: 'string' } }),
          ...timestamps,
        },
      },
      ApplicationEdit: { type: 'object', properties: applicationFields,
        description: 'Applicants replace the letter and resume or withdraw. Reviewers submit a status.' },
      ApplicationPatch: { type: 'object', minProperties: 1, properties: applicationFields },
      AlreadyApplied: {
        type: 'object',
        properties: {
          error: { type: 'string', example: 'Conflict' },
          message: { type: 'string', example: 'User has already applied for this job posting' },
        },
      },
    },
  },
};

const { paths, components } = document;
for (const [schema, required] of Object.entries({
  ApplicationInput: ['jobPostingId'], ApplyInput: [], CandidateInput: ['jobPostingId'],
})) {
  components.schemas[schema] = {
    type: 'object', ...(required.length ? { required } : {}),
    properties: {
      ...Object.fromEntries(required.map((key) => [key, { type: 'string', format: 'uuid' }])),
      ...applicationFields, status: { type: 'string', enum: ['applied'] },
    },
  };
}

Object.assign(paths,
  relatedPaths('/api/users/{id}/jobs', { list: paths['/api/jobs'], item: paths['/api/jobs/{id}'] }, 'JobInput'),
  relatedPaths('/api/jobs/{id}/applications', applications, 'ApplyInput'),
  relatedPaths('/api/users/{id}/applications', applications, 'CandidateInput'),
  relatedPaths('/api/users/{userId}/jobs/{jobId}/applications', applications, 'ApplyInput'),
);
paths['/health'] = paths['/api/health'];
paths['/live'] = paths['/api/live'] = { get: {
  summary: 'Process liveness', responses: { 200: ok('Alive', summary({
    status: { type: 'string', enum: ['alive'] }, uptime: { type: 'object' }, timestamp: { type: 'string', format: 'date-time' },
  })) },
} };
const text = { schema: { type: 'string' } };
paths['/hello'] = { get: { summary: 'Default greeting', responses: {
  200: { description: 'Greeting', content: { 'text/plain': text } },
} } };
for (const key of ['/hello/{name}', '/sum/{number1}/{number2}']) {
  paths[key].get.responses[200].content['text/plain'] = text;
}
for (const key of ['docs', 'swagger', 'openapi.json', 'swagger.json', 'error-test']) {
  const diagnostic = key === 'error-test';
  const summary = diagnostic ? 'Local error diagnostic' : key.endsWith('.json') ? 'OpenAPI document' : 'Swagger UI';
  paths['/api/' + key] = { get: { tags: ['System'], summary, responses: diagnostic ?
    { 500: errorResponse('Development only') } : { 200: { description: summary }, 301: { description: 'UI directory' } } } };
}
for (const item of Object.values(paths)) {
  if (!item.delete) continue;
  item.delete.parameters = [{ in: 'header', name: 'Prefer', schema: { type: 'string', example: 'return=minimal' } }];
  item.delete.responses[204] = { description: 'Deleted without a response body' };
}
const signed = [{ bearerAuth: [] }, { sessionCookie: [] }];
for (const name of ['login', 'register', 'activate', 'logout', 'me']) {
  const secured = name === 'me' || name === 'logout';
  const empty = ['logout', 'activate'].includes(name);
  const success = name === 'me' ? ref('User') : summary({ user: ref('User'), token: { type: 'string' },
    ...name === 'register' ? { verification: { type: 'string' } } : {} });
  paths['/api/auth/' + name] = { [name === 'me' ? 'get' : 'post']: {
    summary: 'Account ' + name, tags: ['Accounts'], security: secured ? signed : [],
    ...secured ? {} : { requestBody: { required: true, ...json({
      type: 'object', required: ['password', name === 'activate' ? 'token' : 'email', ...name === 'register' ? ['name'] : []],
      properties: { ...name === 'register' ? { ...userFields, role: { type: 'string', enum: ['student','alumni'] } } : {},
        ...name === 'activate' ? { token: { type: 'string' } } : { email: userFields.email },
        password: { type: 'string', format: 'password' } },
    }) } },
    responses: {
      [empty ? 204 : name === 'register' ? 201 : 200]: empty ? { description: 'Complete' } : ok('Account', success),
      400: errorResponse('Invalid input'), 401: errorResponse('Invalid session or credentials'), 409: errorResponse('Duplicate email'),
    },
  } };
}
for (const [path, operations] of Object.entries(paths)) {
  if (!/^\/api\/(users|jobs|announcements|applications)\b/.test(path)) continue;
  for (const [method, op] of Object.entries(operations)) {
    if (!op.responses || (method === 'get' && /^\/api\/(jobs|announcements)(\/\{id\})?$/.test(path))) continue;
    op.security = signed;
    op.responses[401] = errorResponse('Sign in first');
    op.responses[403] = errorResponse('Access denied');
  }
}
const adminErrors = { 401: errorResponse('Sign in first'), 403: errorResponse('Administrator access required') };
paths['/api/admin/overview'] = { get: {
  summary: 'Read campus totals, account access and recent errors', security: signed,
  responses: { ...adminErrors, 200: ok('Administration', summary({
    counts: { type: 'object', additionalProperties: { type: 'integer' } },
    users: { type: 'array', items: summary({ id: { type: 'string', format: 'uuid' }, name: userFields.name,
      role: membershipRole, emailVerified: { type: 'boolean' }, isAlumni: { type: 'boolean' } }) },
    mail: { type: 'object' },
    errors: { type: 'array', maxItems: 15, items: { type: 'object' } },
  })) },
} };
paths['/api/admin/users/{id}/role'] = { patch: {
  summary: 'Change a membership role', security: signed, parameters: [idParam('Account UUID')],
  requestBody: { required: true, ...json({ ...summary({ role: membershipRole }), required: ['role'] }) },
  responses: { ...adminErrors, 200: ok('Updated account', ref('User')), 400: errorResponse('Invalid role'),
    404: errorResponse('Unknown account'), 409: errorResponse('Last active administrator') },
} };
paths['/api/auth/verify-email'] = { get: {
  summary: 'Confirm a mailbox', parameters: [{ name: 'token', in: 'query', required: true, schema: { type: 'string' } }],
  responses: { 204: { description: 'Verified' }, 400: errorResponse('Invalid or expired token') },
} };
for (const [key, fields, success] of [
  ['auth/forgot-password', ['email'], 202], ['auth/reset-password', ['token', 'password'], 204],
  ['admin/mail-test', ['to', 'subject', 'message'], 200],
]) {
  const test = key.startsWith('admin');
  paths['/api/' + key] = { post: {
    summary: key.split('/')[1].replaceAll('-', ' '), security: test ? signed : [],
    requestBody: { required: true, ...json({ type: 'object', required: fields,
      properties: Object.fromEntries(fields.map((field) => [field, { type: 'string' }])) }) },
    responses: { [success]: { description: 'Request processed' }, 400: errorResponse('Invalid input'),
      ...test ? { ...adminErrors, 503: { description: 'Mail unavailable' } } : {} },
  } };
}
for (const [path, description] of Object.entries({
  status: 'Service modes and latest known states',
  'campus-weather': 'Weather for Beyazıt including observation time and freshness',
  'media-status': 'Profile image availability',
})) {
  paths['/api/services/' + path] = { get: { summary: description, responses: {
    200: ok(description, { type: 'object' }),
  } } };
}
module.exports = document;
