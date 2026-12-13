require('dotenv').config();
const path = require('path');
const Database = require('better-sqlite3');
const email = String(process.argv[2] || '').trim().toLowerCase();
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
 console.error('Usage: npm run admin:promote -- customer@example.com');
 process.exit(1);
}
const db = new Database(path.join(__dirname, '..', 'data', 'dartzone.sqlite'));
const user = db.prepare('SELECT id,email,role FROM users WHERE email=?').get(email);
if (!user) {
 console.error('No registered account found for that email. Register through account.html first.');
 process.exit(1);
}
if (user.role === 'admin') {
 console.log(`${email} is already an administrator.`);
 process.exit(0);
}
db.prepare("UPDATE users SET role='admin' WHERE id=?").run(user.id);
console.log(`Administrator access granted to ${email}. Sign out and sign in again to refresh the session.`);
db.close();
