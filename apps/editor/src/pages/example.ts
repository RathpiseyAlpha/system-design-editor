/** Kept executable by example.test.ts so visitors can paste it into the code editor. */
export const HOME_EXAMPLE = `Customers: client
web-lb: load-balancer
app-1, app-2: vm
orders-db: relational-db

Customers > web-lb "HTTPS"
web-lb > app-1, app-2
app-1 > orders-db "SQL"`;
