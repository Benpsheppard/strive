// questSlice.js

import { createSlice, createAsyncThunk } from '@reduxjs/toolkit'
import questService from './questService'
import { getErrorMessage } from '../../utils/getErrorMessage.js'

const initialState = {
    quests: { daily: [], weekly: [], monthly: [] },
    respins: null, // { used, remaining, limit, resetsOn }
    respinningId: null,
    lastRespunId: null, // the newest respun quest, so its card can play the swap animation
    isError: false,
    isSuccess: false,
    isLoading: false,
    message: '',
}

export const getQuests = createAsyncThunk('quests/getAll', async (_, thunkAPI) => {
    try {
        const token = thunkAPI.getState().auth.user.token
        return await questService.getQuests(token)
    } catch (error) {
        const message = getErrorMessage(error)
        return thunkAPI.rejectWithValue(message)
    }
})

export const generateQuests = createAsyncThunk('quests/generate', async (duration, thunkAPI) => {
    try {
        const token = thunkAPI.getState().auth.user.token
        return await questService.generateQuests(duration, token)
    } catch (error) {
        const message = getErrorMessage(error)
        return thunkAPI.rejectWithValue(message)
    }
})

export const respinQuest = createAsyncThunk('quests/respin', async (questId, thunkAPI) => {
    try {
        const token = thunkAPI.getState().auth.user.token
        return await questService.respinQuest(questId, token)
    } catch (error) {
        const message = getErrorMessage(error)
        return thunkAPI.rejectWithValue(message)
    }
})

export const questSlice = createSlice({
    name: 'quest',
    initialState,
    reducers: {
        reset: () => initialState,
        resetFlags: (state) => {
            state.isError = false
            state.isSuccess = false
            state.isLoading = false
            state.message = ''
        }
    },
    extraReducers: (builder) => {
        builder
        // Get Quests
            .addCase(getQuests.pending, (state) => {
                state.isLoading = true
            })
            .addCase(getQuests.fulfilled, (state, action) => {
                state.isLoading = false
                state.isSuccess = true
                state.quests = action.payload.quests
                state.respins = action.payload.respins ?? null
                state.lastRespunId = null
            })
            .addCase(getQuests.rejected, (state, action) => {
                state.isLoading = false
                state.isError = true
                state.message = action.payload
            })
        
        // Generate Quests
            .addCase(generateQuests.pending, (state) => {
                state.isLoading = true
            }) 
            .addCase(generateQuests.fulfilled, (state, action) => {
                state.isLoading = false
                state.isSuccess = true
                // The API returns the newly generated quests; the duration is the thunk argument
                state.quests[action.meta.arg] = action.payload.quests
            })
            .addCase(generateQuests.rejected, (state, action) => {
                state.isLoading = false
                state.isError = true
                state.message = action.payload
            })

        // Respin Quest (errors are shown by the caller, so the quest list stays on screen)
            .addCase(respinQuest.pending, (state, action) => {
                state.respinningId = action.meta.arg
            })
            .addCase(respinQuest.fulfilled, (state, action) => {
                state.respinningId = null
                state.respins = action.payload.respins
                const replacement = action.payload.quest
                state.lastRespunId = replacement._id
                const list = state.quests[replacement.duration] || []
                state.quests[replacement.duration] = list.map(q => q._id === action.meta.arg ? replacement : q)
            })
            .addCase(respinQuest.rejected, (state) => {
                state.respinningId = null
            })
    }
})

export const { reset, resetFlags } = questSlice.actions
export default questSlice.reducer