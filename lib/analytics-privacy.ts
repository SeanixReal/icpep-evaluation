type AnalyticsEvent = {
  properties?: Record<string, unknown>;
};

const LOCATION_PROPERTY = /(?:url|href|host|path|referr|hash)/i;

/** Remove browser-location metadata before any PostHog event leaves the app. */
export function stripLocationProperties<T extends AnalyticsEvent | null>(event: T): T {
  if (!event?.properties) return event;
  const properties = Object.fromEntries(
    Object.entries(event.properties).filter(([key]) => !LOCATION_PROPERTY.test(key)),
  );
  return { ...event, properties } as T;
}
