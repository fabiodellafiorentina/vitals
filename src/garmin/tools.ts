import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { handler } from './format.js';
import { activityId, date, optionalDate, range } from './schemas.js';
import type { PersonalApiClient } from './sdk/client.js';

const READ = { readOnlyHint: true, openWorldHint: true } as const;

export function registerReadTools(server: McpServer, read: () => PersonalApiClient): void {

    // --- Profile -----------------------------------------------------------

    server.registerTool(
        'get_user_settings',
        {
            description: 'User profile settings: units, birth date, height, weight, sleep times, preferences.',
            annotations: READ
        },
        handler(() => read().getUserSettings())
    );

    server.registerTool(
        'get_heart_rate_zones',
        { description: "The user's heart rate zone configuration per sport.", annotations: READ },
        handler(() => read().getHeartRateZones())
    );

    // --- Activities --------------------------------------------------------

    server.registerTool(
        'search_activities',
        {
            description:
                'Lists activities, newest first, with summary metrics (distance, duration, pace, HR, ...). ' +
                'Use the returned activityId with get_activity for full details.',
            inputSchema: z.object({
                startDate: date.optional().describe('Earliest local start date, YYYY-MM-DD'),
                endDate: date.optional().describe('Latest local start date, YYYY-MM-DD'),
                activityType: z
                    .string()
                    .optional()
                    .describe('Parent type key, e.g. running, cycling, swimming, hiking, strength_training'),
                search: z.string().optional().describe('Text to find in activity names and descriptions'),
                limit: z.number().int().min(1).max(100).default(20),
                start: z.number().int().min(0).default(0).describe('Offset for pagination')
            }),
            annotations: READ
        },
        handler((args) => read().searchActivities(args))
    );

    server.registerTool(
        'get_activity',
        {
            description: 'Full details of one activity: summary, measurements and splits.',
            inputSchema: z.object({ activityId }),
            annotations: READ
        },
        handler(({ activityId }) => read().getActivity(activityId))
    );

    server.registerTool(
        'get_activity_workouts',
        {
            description: 'Structured workouts that were followed during an activity.',
            inputSchema: z.object({ activityId }),
            annotations: READ
        },
        handler(({ activityId }) => read().getActivityWorkouts(activityId))
    );

    server.registerTool(
        'get_wellness_activities',
        {
            description: 'Wellness activity summaries (auto-detected moves) for a date range.',
            inputSchema: z.object(range),
            annotations: READ
        },
        handler(({ startDate, endDate }) => read().getWellnessActivities(startDate, endDate))
    );

    // --- Daily summaries ---------------------------------------------------

    server.registerTool(
        'get_daily_summary',
        {
            description:
                'All-day summary for one date: steps, calories, distance, floors, intensity minutes, stress, ' +
                'Body Battery, resting HR.',
            inputSchema: z.object({ date: optionalDate }),
            annotations: READ
        },
        handler(({ date }) => read().getDailySummary(date))
    );

    server.registerTool(
        'get_daily_summaries',
        {
            description: 'Daily summaries for a date range (any length).',
            inputSchema: z.object(range),
            annotations: READ
        },
        handler(({ startDate, endDate }) => read().getDailySummaries(startDate, endDate))
    );

    server.registerTool(
        'get_steps',
        { description: 'Daily step totals and goals for a date range.', inputSchema: z.object(range), annotations: READ },
        handler(({ startDate, endDate }) => read().getSteps(startDate, endDate))
    );

    server.registerTool(
        'get_stress',
        { description: 'Daily stress levels for a date range.', inputSchema: z.object(range), annotations: READ },
        handler(({ startDate, endDate }) => read().getStress(startDate, endDate))
    );

    server.registerTool(
        'get_hydration',
        { description: 'Daily water intake and goals for a date range.', inputSchema: z.object(range), annotations: READ },
        handler(({ startDate, endDate }) => read().getHydration(startDate, endDate))
    );

    // --- Sleep -------------------------------------------------------------

    server.registerTool(
        'get_sleep',
        {
            description:
                'Detailed sleep for the night ending on a date: stages, score, HRV, respiration, sleep need.',
            inputSchema: z.object({ date: optionalDate }),
            annotations: READ
        },
        handler(({ date }) => read().getSleep(date))
    );

    server.registerTool(
        'get_sleep_range',
        { description: 'Sleep summaries for a date range.', inputSchema: z.object(range), annotations: READ },
        handler(({ startDate, endDate }) => read().getSleepRange(startDate, endDate))
    );

    // --- Health metrics ----------------------------------------------------

    server.registerTool(
        'get_heart_rate',
        {
            description: 'Heart rate for a day: resting, min, max and the intraday series.',
            inputSchema: z.object({ date: optionalDate }),
            annotations: READ
        },
        handler(({ date }) => read().getHeartRate(date))
    );

    server.registerTool(
        'get_hrv',
        {
            description: 'Overnight heart rate variability for one date, with baseline and status.',
            inputSchema: z.object({ date: optionalDate }),
            annotations: READ
        },
        handler(({ date }) => read().getHrv(date))
    );

    server.registerTool(
        'get_hrv_range',
        { description: 'Daily HRV summaries for a date range.', inputSchema: z.object(range), annotations: READ },
        handler(({ startDate, endDate }) => read().getHrvRange(startDate, endDate))
    );

    server.registerTool(
        'get_spo2',
        {
            description: 'Pulse ox (SpO2) readings and altitude acclimation for a date.',
            inputSchema: z.object({ date: optionalDate }),
            annotations: READ
        },
        handler(({ date }) => read().getSpO2(date))
    );

    server.registerTool(
        'get_body_battery',
        {
            description: 'Daily Body Battery reports (charged, drained, highs and lows) for a date range.',
            inputSchema: z.object(range),
            annotations: READ
        },
        handler(({ startDate, endDate }) => read().getBodyBattery(startDate, endDate))
    );

    server.registerTool(
        'get_fitness_age',
        {
            description: 'Latest Fitness Age as of a date.',
            inputSchema: z.object({ date: optionalDate }),
            annotations: READ
        },
        handler(({ date }) => read().getFitnessAge(date, { fullHistoryScan: true }))
    );

    // --- Weight ------------------------------------------------------------

    server.registerTool(
        'get_weight',
        {
            description:
                'Weigh-ins (kg) for a date range with daily latest values and the range average.',
            inputSchema: z.object(range),
            annotations: READ
        },
        handler(({ startDate, endDate }) => read().getWeightRange(startDate, endDate))
    );

    server.registerTool(
        'get_weight_goals',
        { description: 'Effective weight goals in a date range.', inputSchema: z.object(range), annotations: READ },
        handler(({ startDate, endDate }) => read().getWeightGoals(startDate, endDate))
    );

    // --- Nutrition, cycle --------------------------------------------------

    server.registerTool(
        'get_nutrition_log',
        {
            description: 'Food log for a date: meals, calories, macros and goals.',
            inputSchema: z.object({ date: optionalDate }),
            annotations: READ
        },
        handler(({ date }) => read().getNutritionLog(date, { includeMedia: false }))
    );

    server.registerTool(
        'get_menstrual_cycle',
        {
            description: 'Menstrual cycle summary and the logged details for a date.',
            inputSchema: z.object({ date: optionalDate }),
            annotations: READ
        },
        handler(async ({ date }) => ({
            summary: await read().getMenstrualCycleSummary(date),
            day: await read().getMenstrualCycleDay(date)
        }))
    );
}
