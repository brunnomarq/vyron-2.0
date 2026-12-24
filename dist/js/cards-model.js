import { dateKey, fromKey } from './dates.js'

function shiftMonth(month, distance) {
  const date = fromKey(month.slice(0, 7) + '-01')
  date.setMonth(date.getMonth() + distance)
  return dateKey(date).slice(0, 7) + '-01'
}

function dayInMonth(month, day) {
  const first = fromKey(month)
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  first.setDate(Math.min(day, last))
  return dateKey(first)
}

export function firstBillMonth(purchasedOn, closing, due) {
  let month = purchasedOn.slice(0, 7) + '-01'
  if (purchasedOn > dayInMonth(month, closing)) month = shiftMonth(month, 1)
  return due <= closing ? shiftMonth(month, 1) : month
}

export function billDueDate(month, card) {
  return dayInMonth(month, Number(card.detail?.paymentDay) || 1)
}

export function purchaseSchedule(purchase) {
  const value = Number(purchase.cents)
  const count = Number(purchase.installments)
  const base = Math.floor(value / count)
  const remainder = value % count
  return Array.from({length:count},(_,index)=>({
    purchase,
    month: shiftMonth(purchase.first_bill_month,index),
    cents: base + (index < remainder ? 1 : 0),
    number: index + 1,
  }))
}

export function cardOverview(card, purchases, settlements, month) {
  const paidMonths = new Set(settlements.map(row=>row.bill_month))
  const schedule = purchases.flatMap(purchaseSchedule)
  const lines = schedule.filter(line=>line.month===month)
    .sort((first,second)=>second.purchase.purchased_on.localeCompare(first.purchase.purchased_on))
  const balance = schedule.reduce((sum,line)=>sum+(paidMonths.has(line.month)?0:line.cents),0)
  const outside = Number(card.detail?.used) || 0
  return {
    lines,
    invoice: lines.reduce((sum,line)=>sum+line.cents,0),
    upcoming: schedule.reduce((sum,line)=>sum+(line.month>month && !paidMonths.has(line.month)?line.cents:0),0),
    available: Number(card.cents)-balance-outside,
    outside,
    paid: settlements.find(row=>row.bill_month===month),
    paidMonths,
  }
}
