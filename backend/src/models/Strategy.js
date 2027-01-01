const mongoose = require('mongoose')
const { Mixed, ObjectId } = mongoose.Schema.Types

const strategySchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true, index: true },
    brandName: { type: String },
    input: { type: Mixed, required: true },     // what the owner asked for, see readInput
    calendar: { type: Mixed, required: true },  // dates, counts and targets, see strategyCalendar.js
    advice: { type: Mixed, required: true },    // what the AI wrote, see strategy.service.js
    // The day by day plan, a few weeks at a time: { fromWeek, toWeek, weeks, posts }
    plan: { type: [Mixed], default: [] },
    done: { type: [String], default: [] },      // e.g. "post-12", "task-3-1", "first-0"
  },
  { timestamps: true, minimize: false }
)

strategySchema.index({ user: 1, createdAt: -1 })

module.exports = mongoose.model('Strategy', strategySchema)
