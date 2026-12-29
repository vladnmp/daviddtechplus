// A run that reads for a while pins its trades or cases when it is done. Opening its chart then is as described, but
// not once the member has moved to another chart since the run began: that chart stays, the pins wait on their own.

/** The chart a run began on (null: none was open). */
type On = { coin: string; interval: string } | null

/** Whether another chart is open now than when the run began. */
export const hasMoved = (began: On, now: On): boolean => now !== null && (began === null || began.coin !== now.coin || began.interval !== now.interval)

/** What pinLayer returns for pins that wait on a chart that is not open. */
export const AWAY = -1

/** Where pins are that wait on their own chart: `what` ("The 26 unseen trades are"), the chart's name, and the command that opens it. */
export const awaySaid = (what: string, name: string, command: string): string => `${what} on the ${name} chart, as you opened another one meanwhile: ${command} opens it.`
