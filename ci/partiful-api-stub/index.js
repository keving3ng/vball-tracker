"use strict";
// CI-only stub: every export throws if actually called. Typecheck and build never call them.
const names = ["getValidToken","deserialize","deserializeFields","deserializeGuest","getCreatedEvents","getUpcomingEvents","getPastEvents","getEventPermission","getContacts","getUsers","getMyUserDoc","getEventGuests"];
for (const name of names) {
  exports[name] = () => { throw new Error("@keg/partiful-api is a CI stub: " + name); };
}
