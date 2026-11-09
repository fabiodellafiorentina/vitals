import { z } from 'zod';

export const date = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
    .describe('Calendar date, YYYY-MM-DD');

export const optionalDate = date.optional().describe('Calendar date, YYYY-MM-DD (default: today)');

export const range = {
    startDate: date.describe('First day, YYYY-MM-DD (inclusive)'),
    endDate: date.describe('Last day, YYYY-MM-DD (inclusive)')
};

export const activityId = z.number().int().positive().describe('Garmin activity ID');
