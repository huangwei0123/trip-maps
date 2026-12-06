---
name: feature
description: Full agent pipeline for a PhotoOnMaps change — planner → generator → evaluator (loop until approved) → documenter. Use when the user asks to add/change a feature or fix a non-trivial bug.
argument-hint: <describe the feature or change>
---

Run the PhotoOnMaps delivery pipeline for: **$ARGUMENTS**

You (the main session) orchestrate. Subagents cannot call each other, so pass each agent the paths and context it needs.

1. **Plan:** launch the `planner` agent with the request. When it returns, show the user the plan path, a summary, and any open questions. If an open question changes the design materially, ask the user before continuing. Otherwise continue with the recommended defaults.
2. **Build:** launch the `generator` agent with the plan path and the instruction "implement on the plan's feature branch, commit, do not push".
3. **Evaluate:** launch the `evaluator` agent in review mode with the plan path and branch.
   - If it returns CHANGES REQUESTED, send the numbered fixes back to the `generator` (the same agent via SendMessage, or a new one with the evaluation path), then re-evaluate. Stop after 3 rounds and report the remaining issues to the user.
4. **Document:** if the change is user-facing, launch the `documenter` agent with the plan path and diff summary to update `user-guide.html` and `docs/user-guide/`.
5. **Report** to the user: the branch name, commits, the evaluator verdict, docs updated, and deploy steps (push the branch → open a PR → merge → cPanel *Deploy HEAD Commit*, plus any migration or config steps from the plan). Don't push or open a PR unless the user asks.
