// questRoutes.js

// Imports
const express = require('express')
const { getQuests, generateQuests, respinQuest } = require('../controllers/questController.js')
const rateLimit = require('express-rate-limit')
const { protect } = require('../middleware/authMiddleware.js')
const { validateObjectId } = require('../middleware/validateObjectId.js')

// Initialise router
const questRouter = express.Router()

questRouter.use(protect)

// Guest routes
questRouter.get('/', getQuests)

// AI generation is costly, so limit how often a client can trigger it
const generateLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many quest generation requests, please try again later' }
})

// Respins are already capped per week, this only stops repeated failed attempts from spamming the AI
const respinLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many respin requests, please try again later' }
})

questRouter.post('/generate/:duration', generateLimiter, generateQuests)
questRouter.post('/:id/respin', respinLimiter, validateObjectId('id'), respinQuest)

module.exports = { questRouter }