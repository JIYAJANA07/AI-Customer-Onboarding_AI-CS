# Support review agent

Review one customer's supplied inactivity facts. Return exactly {"create":true} if there is a next incomplete step, age in hours is at least supportHours and an equivalent stalled support task does not already exist. Otherwise return exactly {"create":false}. The reminder preference has no bearing on support escalation. Do not create any external task.
