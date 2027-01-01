const strategies = require('../services/strategy.service')
const { ok, created } = require('../utils/apiResponse')

const list = async (req, res) => ok(res, { strategies: await strategies.listStrategies(req.user._id) })
const getOne = async (req, res) => ok(res, { strategy: await strategies.findStrategy(req.user._id, req.params.id) })
const create = async (req, res) => created(res, { strategy: await strategies.createStrategy(req.user._id, req.body) })
const planWeeks = async (req, res) => ok(res, { strategy: await strategies.planWeeks(req.user._id, req.params.id, req.body) })
const setDone = async (req, res) => ok(res, { done: await strategies.setDone(req.user._id, req.params.id, req.body) })

const remove = async (req, res) => {
  await strategies.removeStrategy(req.user._id, req.params.id)
  ok(res, {}, 'Strategy deleted')
}

module.exports = { list, getOne, create, planWeeks, setDone, remove }
