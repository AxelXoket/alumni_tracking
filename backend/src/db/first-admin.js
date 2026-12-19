const { transaction, close } = require('./pool');
const { assertUuid } = require('../lib/validate');

async function firstAdmin(id) {
  assertUuid(id, 'account');
  await transaction(async (client) => {
    await client.query('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
    const { rows } = await client.query("SELECT 1 FROM users WHERE role = 'admin' AND password_hash IS NOT NULL");
    if (rows.length) throw new Error('An active administrator already exists');
    const result = await client.query(`UPDATE users SET role = 'admin'
      WHERE id = $1 AND email_verified AND password_hash IS NOT NULL`, [id]);
    if (!result.rowCount) throw new Error('Choose an active account with a verified email');
  });
}

if (require.main === module) {
  firstAdmin(process.argv[2]).then(() => console.log('Administrator enabled')).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  }).finally(close);
}

module.exports = firstAdmin;
