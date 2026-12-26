#!/usr/bin/env node
import crypto from 'node:crypto';

const passphrase = process.argv[2];
if (!passphrase || passphrase.length < 6) {
  console.error('Usage: node hash-secret.mjs "<your-developer-passphrase>" (min 6 chars)');
  process.exit(1);
}

const salt = crypto.randomBytes(16).toString('hex');
const derived = crypto.scryptSync(passphrase, Buffer.from(salt, 'hex'), 32).toString('hex');
console.log(`\nDEVELOPER_SECRET_HASH=scrypt$${salt}$${derived}`);
console.log(`JWT_SIGNING_SECRET=${crypto.randomBytes(32).toString('hex')}`);
console.log('DEVELOPER_TOKEN_VERSION=1\n');
