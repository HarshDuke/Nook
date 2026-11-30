// Allocate and persist the reference in the same mutation as the assessment write.
export async function assessmentReference(db, row) {
  if (row?.reference) return row.reference;
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (let attempt = 0; attempt < 20; attempt++) {
    let reference = '';
    for (let i = 0; i < 6; i++) reference += letters[Math.floor(Math.random() * letters.length)];
    const existing = await db.query('assessments').withIndex('reference', q => q.eq('reference', reference)).first();
    if (!existing) {
      if (row) await db.patch(row._id, {reference});
      return reference;
    }
  }
  throw Error('Could not allocate an assessment reference. Please retry.');
}
