const {randomBytes}=require('node:crypto');

async function bookingReference(db, bytes=randomBytes) {
  for(let attempt=0;attempt<10;attempt++) {
    const reference='TB-'+bytes(4).toString('hex').toUpperCase();
    if(!await db.prepare('SELECT 1 FROM table_bookings WHERE reference=?').get(reference))return reference;
  }
  throw Object.assign(new Error('Could not generate a booking reference. Please try again.'),{status:409});
}

module.exports={bookingReference};
