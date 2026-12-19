const db = require('../db/pool');
const { UUID_PATTERN } = require('../lib/validate');
const { likePattern } = require('../lib/sql');

/**
 * Job posting model (`job_postings`). Every job belongs to the user who
 * posted it (one-to-many). Reads join `users`, so each job carries a small
 * `postedBy` summary that the pages can show without an extra request.
 */

const JOB_STATUSES = ['active', 'draft', 'closed'];
const WORK_MODES = ['onsite', 'hybrid', 'remote'];
const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'internship', 'contract'];

const FIELD_COLUMNS = {
  title: 'title',
  company: 'company',
  location: 'location',
  workMode: 'work_mode',
  employmentType: 'employment_type',
  description: 'description',
  city: 'city',
  requirements: 'requirements',
  salary: 'salary',
  contactEmail: 'contact_email',
  applicationDeadline: 'application_deadline',
  status: 'status',
};

const SELECT = `
  SELECT j.id, j.user_id, j.title, j.company, j.location, j.work_mode, j.employment_type,
         j.city, j.requirements, j.salary, j.contact_email, j.status,
         to_char(j.application_deadline, 'YYYY-MM-DD') AS deadline,
         j.description, j.created_at, j.updated_at,
         u.name AS poster_name,
         (SELECT count(*)::int FROM applications a WHERE a.job_posting_id = j.id) AS application_count
    FROM job_postings j
    JOIN users u ON u.id = j.user_id`;

function toJob(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    company: row.company,
    location: row.location,
    workMode: row.work_mode,
    employmentType: row.employment_type,
    description: row.description,
    city: row.city ?? row.location,
    requirements: row.requirements,
    salary: row.salary,
    contactEmail: row.contact_email,
    applicationDeadline: row.deadline,
    status: row.status,
    applicationCount: row.application_count,
    postedBy: { id: row.user_id, name: row.poster_name },
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const isUuid = (id) => typeof id === 'string' && UUID_PATTERN.test(id);

class JobPostingModel {
  async findAll({ search, company, city, ...filters } = {}) {
    const where = [];
    const params = [];
    for (const key of ['userId', 'workMode', 'employmentType', 'status']) {
      if (!filters[key]) continue;
      const column = key === 'userId' ? 'user_id' : FIELD_COLUMNS[key];
      where.push(`j.${column} = $${params.push(filters[key])}`);
    }
    if (filters.visibleTo !== undefined) {
      where.push(filters.visibleTo ? `(j.status='active' OR j.user_id=$${params.push(filters.visibleTo)})` : "j.status='active'");
    }
    if (company) where.push(`j.company ILIKE $${params.push(likePattern(company))}`);
    if (city) where.push(`COALESCE(j.city, j.location) ILIKE $${params.push(likePattern(city))}`);
    if (search) {
      params.push(likePattern(search));
      const n = params.length;
      where.push(`(j.title ILIKE $${n} OR j.company ILIKE $${n} OR j.location ILIKE $${n} OR j.city ILIKE $${n} OR j.description ILIKE $${n} OR u.name ILIKE $${n})`);
    }
    const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { rows } = await db.getPool().query(`${SELECT} ${filter} ORDER BY j.created_at DESC, j.id`, params);
    return rows.map(toJob);
  }

  async findById(id, { editing = false } = {}) {
    if (!isUuid(id)) return null;
    const { rows } = await db.getPool().query(`${SELECT} WHERE j.id = $1`, [id]);
    const job = toJob(rows[0]);
    if (editing && job) job.city = rows[0].city;
    return job;
  }

  async findByUserId(userId) {
    if (!isUuid(userId)) return [];
    return this.findAll({ userId });
  }

  /** `data.userId` must reference an existing user (checked by the service). */
  async create(data, client = db.getPool()) {
    const { rows } = await client.query(
      `INSERT INTO job_postings (id, user_id, title, company, location, work_mode, employment_type, description,
                                 city, requirements, salary, contact_email, application_deadline, status)
       VALUES (COALESCE($1, gen_random_uuid()), $2, $3, $4, $5, COALESCE($6, 'onsite'), COALESCE($7, 'full_time'), $8,
               $9, $10, $11, $12, $13, COALESCE($14, 'active'))
       RETURNING id`,
      [
        data.id ?? null,
        data.userId,
        data.title,
        data.company,
        data.location ?? null,
        data.workMode ?? null,
        data.employmentType ?? null,
        data.description ?? null,
        data.city, data.requirements, data.salary, data.contactEmail, data.applicationDeadline, data.status,
      ],
    );
    return this.findById(rows[0].id);
  }

  async update(id, changes) {
    if (!isUuid(id)) return null;
    const sets = [];
    const params = [];
    for (const [field, column] of Object.entries(FIELD_COLUMNS)) {
      if (field in changes) {
        params.push(changes[field]);
        sets.push(`${column} = $${params.length}`);
      }
    }
    if (sets.length > 0) {
      params.push(id);
      const { rowCount } = await db
        .getPool()
        .query(`UPDATE job_postings SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
      if (rowCount === 0) return null;
    }
    return this.findById(id);
  }

  async delete(id) {
    if (!isUuid(id)) return false;
    const { rowCount } = await db.getPool().query('DELETE FROM job_postings WHERE id = $1', [id]);
    return rowCount > 0;
  }

  async count() {
    const { rows } = await db.getPool().query('SELECT count(*)::int AS total FROM job_postings');
    return rows[0].total;
  }
}

const jobPostingModel = new JobPostingModel();

module.exports = { JobPostingModel, jobPostingModel, JOB_STATUSES, WORK_MODES, EMPLOYMENT_TYPES };
