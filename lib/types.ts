export type Point = { lat: number; lng: number };
export type Station = Point & {
  id: string; name: string; operator: string; sources: string[];
  connectors: { id: string; powerKw: number | null; price: number | null }[];
  aliases: string[]; address: string; leg: number; opening: string;
};
export type ConnectorState = {
  stationId: string; connectorId: string; state: string; soc: number | null;
  power: number | null; receivedAt: string; source: string;
};
export type StatusResponse = { connectors: ConnectorState[]; errors: string[] };
export type Settings = {
  date: string; consumption: number; reserve: number; margin: number;
  mainId: string; backupId: string; afterId: string; afterBackupId: string; distanceKm: number;
  backupExtraKm: number; distanceConfirmed: boolean; entry: "kham" | "sikhio";
  lowData: boolean;
  roadFactor?: number; chargeTarget?: number;
};
export type TripEvent = {
  id: string; at: string; kind: "battery" | "charge" | "settings";
  battery?: number; before?: number; after?: number; odometer?: number;
  energy?: number; cost?: number; stationId?: string; stationName?: string;
  historical?: boolean; note?: string; settings?: Settings;
  sessionId?: string; lat?: number; lng?: number;
};
export type TripData = { schemaVersion: 1; events: TripEvent[] };
