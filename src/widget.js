// -----------------------------------------------------------------------------
// The "Glucose" dashboard widget: latest value, trend arrow, delta and history
// chart. Pure function of the tracker state, so it is unit-testable.
// -----------------------------------------------------------------------------

import { FEATURE, deviceIds } from './sensor.js';

export const DEFAULT_INTERVAL = 'last-twelve-hours';

const LEVEL_COLORS = {
  very_low: 'danger',
  low: 'warning',
  normal: 'success',
  high: 'warning',
  very_high: 'danger',
};

const LEVEL_LABELS = {
  very_low: { en: 'Very low', fr: 'Très bas' },
  low: { en: 'Low', fr: 'Bas' },
  normal: { en: 'Normal', fr: 'Normal' },
  high: { en: 'High', fr: 'Haut' },
  very_high: { en: 'Very high', fr: 'Très haut' },
};

const TRENDS = {
  DoubleDown: { arrow: '⇊', label: { en: 'Falling fast', fr: 'Chute rapide' } },
  SingleDown: { arrow: '↓', label: { en: 'Falling', fr: 'En baisse' } },
  FortyFiveDown: { arrow: '↘', label: { en: 'Falling slowly', fr: 'Baisse lente' } },
  Flat: { arrow: '→', label: { en: 'Stable', fr: 'Stable' } },
  FortyFiveUp: { arrow: '↗', label: { en: 'Rising slowly', fr: 'Hausse lente' } },
  SingleUp: { arrow: '↑', label: { en: 'Rising', fr: 'En hausse' } },
  DoubleUp: { arrow: '⇈', label: { en: 'Rising fast', fr: 'Hausse rapide' } },
};
const UNKNOWN_TREND = { arrow: '?', label: { en: 'Unknown trend', fr: 'Tendance inconnue' } };

function signed(delta) {
  const rounded = Math.round(delta);
  return rounded > 0 ? `+${rounded}` : String(rounded);
}

function chart(gladys, settings) {
  return {
    type: 'chart',
    chart_type: 'line',
    title: { en: 'Glucose (mg/dL)', fr: 'Glycémie (mg/dL)' },
    unit: 'mg/dL',
    // Bound to the feature: Gladys draws its own history and keeps it live.
    device_features: [deviceIds(gladys).feature(FEATURE.GLUCOSE)],
    interval: settings.interval || DEFAULT_INTERVAL,
  };
}

/**
 * Widget content for the last known reading.
 * @param {object|null} state - The GlucoseTracker state.
 */
export function buildWidget(gladys, state, settings = {}, now = Date.now()) {
  if (!state) {
    return {
      ttl_seconds: 60,
      components: [
        {
          type: 'text',
          text: {
            en: 'Waiting for a first value. Check the integration setup.',
            fr: "En attente d'une première valeur. Vérifiez la configuration de l'intégration.",
          },
        },
      ],
    };
  }

  const { sgv, delta = null, direction = null, level, lost, date } = state;
  const minutes = Math.max(0, Math.round((now - date) / 60000));
  const trend = TRENDS[direction] ?? UNKNOWN_TREND;
  // An old value must not look current: no level color, no trend, no delta.
  const tiles = [
    {
      type: 'value',
      value: sgv,
      unit: 'mg/dL',
      label: lost ? { en: 'Last known', fr: 'Dernière connue' } : LEVEL_LABELS[level],
      icon: 'droplet',
      color: lost ? 'neutral' : LEVEL_COLORS[level],
    },
  ];
  if (!lost) {
    tiles.push({ type: 'value', value: trend.arrow, label: trend.label });
    if (delta !== null) {
      tiles.push({
        type: 'value',
        value: signed(delta),
        unit: 'mg/dL',
        label: { en: 'Over 5 minutes', fr: 'Sur 5 minutes' },
      });
    }
  }
  return {
    ttl_seconds: 60,
    components: [
      ...tiles,
      chart(gladys, settings),
      {
        type: 'text',
        variant: 'caption',
        text: lost
          ? {
              en: `Data lost: no value for ${minutes} min. Not a medical device.`,
              fr: `Données perdues : rien depuis ${minutes} min. Pas un dispositif médical.`,
            }
          : {
              en: `Updated ${minutes} min ago. Not a medical device.`,
              fr: `Mis à jour il y a ${minutes} min. Pas un dispositif médical.`,
            },
      },
    ],
  };
}
