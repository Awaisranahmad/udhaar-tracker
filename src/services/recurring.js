'use strict';

/**
 * Recurring-expense generation: creates real expenses for templates whose
 * next_due_date has arrived, then advances each template to its next date.
 * Weekly templates advance 7 days; monthly templates advance one month
 * (clamped to the last day of the month).
 *
 * Catch-up: if the app was not opened for a while, one generate-due run
 * creates EVERY missed occurrence (each dated on its own due date), not
 * just the oldest one - a monthly mess bill missed for three months
 * produces three expenses in one run. A per-template cap keeps a template
 * with a very old next_due_date from creating an unbounded number of
 * expenses in a single run; anything still due is picked up by the next run.
 */
const { addDays, addMonths } = require('../utils/dates');

const MAX_CATCH_UP_PER_TEMPLATE = 366;

function nextDueDate(template, fromDate) {
  if (template.frequency === 'weekly') return addDays(fromDate, 7);
  return addMonths(fromDate, 1);
}

/**
 * Generate due expenses. Returns the created expenses.
 * `deps`: { recurringModel, expensesModel, today }
 */
function generateDue({ recurringModel, expensesModel, today }) {
  const due = recurringModel.listDue(today);
  const created = [];
  for (const template of due) {
    const splits = (template.split_person_ids || []).map((personId) => ({ person_id: personId }));
    let dueDate = template.next_due_date;
    let generatedForTemplate = 0;
    while (dueDate <= today && generatedForTemplate < MAX_CATCH_UP_PER_TEMPLATE) {
      const expense = expensesModel.create({
        title: template.title,
        category: template.category,
        amountPkr: template.amount_paisa / 100,
        payerId: template.payer_id,
        expenseDate: dueDate,
        notes: 'Auto-generated from recurring expense.',
        splits: splits.length > 0 ? splits : [{ person_id: template.payer_id }],
        recurringId: template.id,
      });
      // Advance (and persist) after each expense, so a failure part-way
      // through a catch-up never re-creates an expense already generated.
      dueDate = nextDueDate(template, dueDate);
      recurringModel.update(template.id, { next_due_date: dueDate });
      created.push(expense);
      generatedForTemplate += 1;
    }
  }
  return created;
}

module.exports = { generateDue, nextDueDate, MAX_CATCH_UP_PER_TEMPLATE };
