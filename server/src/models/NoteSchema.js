import mongoose from 'mongoose'

// A note on a record's running log (`noteLog: [NoteSchema]`), used by
// installations and quotations. Routes: routes/noteLog.js.
export const NoteSchema = new mongoose.Schema({
  body: { type: String, required: true, trim: true, maxlength: 4000 },
  author: String,
  authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  editedAt: Date,
}, { _id: true, timestamps: true })
