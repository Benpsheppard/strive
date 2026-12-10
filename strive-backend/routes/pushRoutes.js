// pushRoutes.js

const express = require('express')
const { getPushKey, subscribe, unsubscribe, scheduleRestPush, cancelRestPush } = require('../controllers/pushController.js')
const { protect } = require('../middleware/authMiddleware.js')

const pushRouter = express.Router()

pushRouter.use(protect)

pushRouter.get('/key', getPushKey)

pushRouter.route('/subscribe')
    .post(subscribe)
    .delete(unsubscribe)

pushRouter.route('/rest')
    .put(scheduleRestPush)
    .delete(cancelRestPush)

module.exports = { pushRouter }
