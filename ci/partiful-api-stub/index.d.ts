// CI-only stand-in for the private @keg/partiful-api package (installed by .github/workflows/ci.yml).
// Loose types on purpose: CI typechecks everything except the exact Partiful response shapes.
export interface Guest {
  id: string;
  userId: string;
  name: string;
  status: string;
  count: number;
  rsvpDate: Date;
  rsvpOrigin: string;
  timezone: string;
}
export declare function getValidToken(): Promise<string>;
export declare function deserialize(...args: any[]): any;
export declare function deserializeFields(...args: any[]): any;
export declare function deserializeGuest(doc: any): Guest;
export declare function getCreatedEvents(...args: any[]): Promise<any>;
export declare function getUpcomingEvents(...args: any[]): Promise<any>;
export declare function getPastEvents(...args: any[]): Promise<any>;
export declare function getEventPermission(eventId: string): Promise<any>;
export declare function getContacts(...args: any[]): Promise<any>;
export declare function getUsers(ids: string[]): Promise<any>;
export declare function getMyUserDoc(...args: any[]): Promise<any>;
export declare function getEventGuests(eventId: string): Promise<Guest[]>;
