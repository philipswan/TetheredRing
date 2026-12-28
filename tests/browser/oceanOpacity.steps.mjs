/* global window */
export default async function({page}){await page.waitForFunction(()=>window.done,{timeout:20000});console.log(JSON.stringify(await page.evaluate(()=>window.result)));}