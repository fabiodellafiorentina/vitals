/**
 * Withings measure types (getmeas `type`), keyed by an output name that carries the unit.
 * Source: Withings API reference, "Measure - Getmeas" type table. Types not listed here
 * are still returned, as `type_<n>`, so nothing measured is lost.
 */
export const MEASURE_TYPES = {
    1: 'weight_kg',
    4: 'height_m',
    5: 'fat_free_mass_kg',
    6: 'fat_ratio_pct',
    8: 'fat_mass_kg',
    9: 'diastolic_bp_mmhg',
    10: 'systolic_bp_mmhg',
    11: 'heart_rate_bpm',
    12: 'temperature_c',
    54: 'spo2_pct',
    71: 'body_temperature_c',
    73: 'skin_temperature_c',
    76: 'muscle_mass_kg',
    77: 'hydration_kg',
    88: 'bone_mass_kg',
    91: 'pulse_wave_velocity_m_s',
    123: 'vo2max_ml_min_kg',
    130: 'afib_ecg',
    135: 'qrs_interval_ms',
    136: 'pr_interval_ms',
    137: 'qt_interval_ms',
    138: 'qtc_interval_ms',
    139: 'afib_ppg',
    155: 'vascular_age_years',
    168: 'extracellular_water_kg',
    169: 'intracellular_water_kg',
    170: 'visceral_fat_index',
    226: 'basal_metabolic_rate_kcal',
    227: 'metabolic_age_years'
} as const satisfies Record<number, string>;

export type MeasureKey = (typeof MEASURE_TYPES)[keyof typeof MEASURE_TYPES];

export const MEASURE_KEYS = Object.values(MEASURE_TYPES) as [MeasureKey, ...MeasureKey[]];

const TYPE_BY_KEY = new Map<string, number>(Object.entries(MEASURE_TYPES).map(([type, key]) => [key, Number(type)]));

/** Body composition from a smart scale: the default set for the scale tools. */
export const SCALE_KEYS: MeasureKey[] = [
    'weight_kg',
    'fat_ratio_pct',
    'fat_mass_kg',
    'fat_free_mass_kg',
    'muscle_mass_kg',
    'hydration_kg',
    'bone_mass_kg',
    'visceral_fat_index',
    'extracellular_water_kg',
    'intracellular_water_kg',
    'basal_metabolic_rate_kcal',
    'metabolic_age_years',
    'heart_rate_bpm',
    'pulse_wave_velocity_m_s',
    'vascular_age_years'
];

export function keyOf(type: number): string {
    return (MEASURE_TYPES as Record<number, string>)[type] ?? `type_${type}`;
}

export function typesOf(keys: readonly string[]): number[] {
    return keys.map((k) => TYPE_BY_KEY.get(k)).filter((t): t is number => t !== undefined);
}

/** Real value = value × 10^unit, rounded to the precision Withings sent. */
export function decode(value: number, unit: number): number {
    const v = value * 10 ** unit;
    return unit < 0 ? Number(v.toFixed(-unit)) : v;
}
