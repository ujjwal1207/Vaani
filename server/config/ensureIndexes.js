const mongoose = require('mongoose');
const User = require('../models/User');

/**
 * Reconcile the User collection's indexes with the current schema.
 *
 * Needed because the pre-OAuth schema declared `mobileNumber` (and, in older
 * revisions, `email`) as a plain `unique: true`. Those indexes are non-sparse,
 * so the *second* Google signup — which has no mobile number — fails with
 * `E11000 duplicate key ... mobileNumber: null`. Mongo will not silently
 * replace an index whose key matches but whose options differ; it raises
 * IndexOptionsConflict instead. So drop the offender, then let mongoose
 * recreate it from the schema.
 */
const CONFLICT_CODES = new Set([
  85, // IndexOptionsConflict
  86  // IndexKeySpecsConflict
]);

const SPARSE_UNIQUE_FIELDS = ['mobileNumber', 'email', 'googleId'];

/**
 * Replace a legacy index with its sparse+unique equivalent.
 *
 * Builds the replacement under a temporary name BEFORE dropping the old one.
 * The naive drop-then-recreate order loses the uniqueness constraint entirely
 * if the rebuild fails (duplicate stored nulls, transient error) — and since
 * syncIndexes rejects on first failure, every later index is skipped too. The
 * collection would then silently accept duplicate registrations with nothing
 * but one console.warn at boot to show for it.
 */
const replaceLegacyIndex = async (collection, index, field) => {
  const tempName = `${field}_1_sparse_tmp`;
  const finalName = `${field}_1`; // the name mongoose derives from the schema
  const spec = { unique: true, sparse: true };

  // 1. Build the replacement first. Uniqueness is now enforced by two indexes,
  //    so nothing is unprotected at any point.
  try {
    await collection.createIndex({ [field]: 1 }, { ...spec, name: tempName });
  } catch (err) {
    console.error(
      `✗ Could not build sparse unique index on User.${field}: ${err.message}\n` +
      `  Keeping the legacy index ${index.name}. Passwordless (Google) signups will ` +
      `fail with E11000 until this is resolved — check for duplicate ${field} values.`
    );
    return false;
  }

  // 2. Now the legacy index is redundant.
  try {
    await collection.dropIndex(index.name);
  } catch (err) {
    console.warn(`Built ${tempName} but could not drop ${index.name}:`, err.message);
    return false;
  }

  // 3. Rename to the canonical name: drop the temp, recreate as `<field>_1`.
  //
  //    Mongo rejects a second index with the same key spec under a different
  //    name, so this cannot be done create-then-drop. The swap is safe anyway:
  //    step 1 already proved this exact index builds against the live data,
  //    and ensureIndexes() runs before server.listen(), so no request can slip
  //    through the sub-millisecond window.
  //
  //    syncIndexes() won't tidy this up for us — it sees the temp index as
  //    already satisfying the schema (same key, same options) and leaves it in
  //    place under a name nobody reading the collection would expect.
  if (index.name === finalName) {
    try {
      await collection.dropIndex(tempName);
      await collection.createIndex({ [field]: 1 }, { ...spec, name: finalName });
    } catch (err) {
      console.warn(`Could not rename ${tempName} to ${finalName}:`, err.message);
      // Put the constraint back rather than leaving the field unprotected.
      await collection
        .createIndex({ [field]: 1 }, { ...spec, name: tempName })
        .catch(() => {});
    }
  }

  return true;
};

const dropConflictingIndexes = async () => {
  const collection = User.collection;
  const existing = await collection.indexes();

  for (const index of existing) {
    if (index.name === '_id_') continue;

    const keys = Object.keys(index.key || {});
    if (keys.length !== 1) continue;

    const field = keys[0];
    if (!SPARSE_UNIQUE_FIELDS.includes(field)) continue;

    // Keep it only if it is already unique AND sparse.
    if (index.unique && index.sparse) continue;

    console.log(`Replacing legacy index ${index.name} on User.${field} (unique=${!!index.unique}, sparse=${!!index.sparse})`);
    await replaceLegacyIndex(collection, index, field);
  }
};

/**
 * Confirm every field we care about ends up with a unique+sparse index.
 * syncIndexes() failing partway is otherwise silent.
 */
const verifyIndexes = async () => {
  const indexes = await User.collection.indexes();

  for (const field of SPARSE_UNIQUE_FIELDS) {
    const match = indexes.find(
      i => Object.keys(i.key || {}).length === 1 && i.key[field] === 1 && i.unique && i.sparse
    );
    if (!match) {
      console.error(
        `✗ User.${field} has no unique+sparse index — duplicate values can now be inserted. ` +
        `Inspect the collection's indexes manually.`
      );
    }
  }
};

const ensureIndexes = async () => {
  // connectDB() resolves even when the connection failed in development, so
  // check for a live connection first — otherwise mongoose buffers these
  // commands and stalls startup for bufferTimeoutMS before giving up.
  if (mongoose.connection.readyState !== 1) {
    console.warn('Skipping index sync — no DB connection');
    return;
  }

  try {
    await dropConflictingIndexes();
    await User.syncIndexes();
    console.log('✓ User indexes are in sync');
  } catch (err) {
    if (CONFLICT_CODES.has(err.code)) {
      console.warn('Index conflict persisted after cleanup:', err.message);
    } else {
      // Never let index maintenance take the server down — the app still
      // serves reads and local logins without it.
      console.warn('Index sync incomplete:', err.message);
    }
  }

  // Always verify, including after a failure — a partial sync is the
  // dangerous case and it is otherwise invisible.
  try {
    await verifyIndexes();
  } catch (err) {
    console.warn('Index verification skipped:', err.message);
  }
};

module.exports = ensureIndexes;
