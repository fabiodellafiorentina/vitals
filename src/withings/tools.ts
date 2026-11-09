import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { WithingsClient } from './client.js';
import { handler } from './format.js';
import { MEASURE_KEYS, SCALE_KEYS } from './measures.js';
import { latestMeasures, listDevices, listMeasures, measureTrend } from './service.js';

const READ = { readOnlyHint: true, openWorldHint: true } as const;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const types = z
    .array(z.enum(MEASURE_KEYS))
    .optional()
    .describe(
        `Measures to include (default: all). Scale body composition: ${SCALE_KEYS.join(', ')}. ` +
            'Each key carries its unit (kg, pct, bpm, ...).'
    );

export function registerReadTools(server: McpServer, client: () => WithingsClient): void {
    server.registerTool(
        'get_latest_measures',
        {
            description:
                'Most recent value of every measure (weight, fat %, muscle mass, water, bone mass, visceral fat, ...) ' +
                'with the date it was taken. Start here for "how am I doing now".',
            inputSchema: z.object({
                lookbackDays: z.number().int().min(1).max(3650).default(365).describe('How far back to look'),
                types
            }),
            annotations: READ
        },
        handler((args) => latestMeasures(client(), args))
    );

    server.registerTool(
        'get_measures',
        {
            description:
                'Every weigh-in / measurement in a date range (default: last 30 days), oldest first, with local ' +
                'date and time. One entry per weigh-in; manual: true marks values typed into the app. ' +
                'For long periods prefer get_measure_trend.',
            inputSchema: z.object({
                startDate: date.optional().describe('First day, YYYY-MM-DD (default: 30 days before endDate)'),
                endDate: date.optional().describe('Last day, YYYY-MM-DD (default: today)'),
                types
            }),
            annotations: READ
        },
        handler((args) => listMeasures(client(), args))
    );

    server.registerTool(
        'get_measure_trend',
        {
            description:
                'Measures aggregated by day, week or month (avg/min/max/n) over a date range (default: last 90 days), ' +
                'plus first vs last reading and the change for each measure. Best for trends over months or years.',
            inputSchema: z.object({
                startDate: date.optional().describe('First day, YYYY-MM-DD (default: 90 days before endDate)'),
                endDate: date.optional().describe('Last day, YYYY-MM-DD (default: today)'),
                period: z.enum(['day', 'week', 'month']).default('week'),
                types
            }),
            annotations: READ
        },
        handler((args) => measureTrend(client(), args))
    );

    server.registerTool(
        'get_devices',
        { description: 'Withings devices linked to the account (model, battery, first/last use).', annotations: READ },
        handler(() => listDevices(client()))
    );
}
