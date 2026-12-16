// the words in the user guide. each section is [heading, steps]; a string instead of a list is a paragraph
const shot = (file) => new URL(`../../../design/screenshots/${file}`, import.meta.url).href;

export const TOPICS = [
    { group: "Getting started", id: "sign-in", title: "Signing in", image: shot("sign-in.png"),
      intro: "Every person has their own account. Ask an admin if you don't have one.",
      sections: [
        ["Set your password", ["Open the invitation email and follow the link.", "Enter a new password of at least 8 characters, then enter it again.", "Save it, then sign in."]],
        ["Sign in", ["Open the website.", "Enter your email address and password.", "Select Sign in."]],
        ["Find things quickly", "Use the search icon in the top bar to look up customers, jobs or plates. Press ? to see the keyboard shortcuts."],
      ] },
    { group: "Daily work", id: "customers", title: "Customers and vehicles", image: shot("customers-pg.png"),
      intro: "Add a customer once, then add every vehicle they bring in.",
      sections: [
        ["Add a customer", ["Open Customers and select New Customer.", "Enter the customer's details and their first vehicle.", "Save."]],
        ["Add another vehicle", ["Open the customer's profile.", "Select Add Vehicle, fill in the details and save."]],
        ["Find a customer", "Search by name, phone number or plate number. The profile shows their vehicles and job history."],
      ] },
    { group: "Daily work", id: "jobs", title: "Jobs", image: shot("jobs-pg.png"),
      intro: "A job follows a vehicle from drop-off to delivery.",
      sections: [
        ["Create a job", ["Open Jobs and select New Job.", "Choose the customer and vehicle.", "Describe the problem and set the expected completion date.", "Turn on Customer supplied own parts if they brought parts.", "Select Save job."]],
        ["Update a job", ["Open the job from the list.", "Change the status, parts or details.", "Select Save changes."]],
        ["Add photos", ["Open the job and go to Work order photos.", "Add a Before, After or Receipt photo. Use JPG or PNG, up to 5 MB."]],
        ["Deliver a job", ["Set the status to Ready for Pickup.", "Record the parts used, or tick No shop parts used.", "Upload the receipt, then enter the amount paid and payment date.", "Select Mark as delivered. The text by the button lists anything still missing."]],
        ["Delivered jobs", "A delivered job is locked for staff, so check the details before you deliver it."],
      ] },
    { group: "Daily work", id: "appointments", title: "Appointments", image: shot("appointments-pg.png"),
      intro: "Appointments are saved here and copied to the shop's Google Calendar.",
      sections: [
        ["Book an appointment", ["Open Appointments and select New Appointment.", "Choose the customer and enter the contact number and service.", "Pick the date, time and reminder.", "Select Schedule Appointment."]],
        ["Change an appointment", ["Open the appointment.", "Select Edit, Reschedule or Cancel Appointment."]],
        ["Close an appointment", "Select Completed when the customer comes in, or Mark as missed if they don't. A missed appointment can be rebooked with Reschedule."],
        ["If it says not synced", ["The appointment is still saved.", "Check your internet connection, open the appointment and select Retry.", "If it still fails, tell an admin."]],
      ] },
    { group: "Admin", id: "reports", title: "Reports", admin: true, image: shot("reports-pg.png"),
      intro: "See how the shop is doing over a week, month or year.",
      sections: [
        ["View a report", ["Open Reports.", "Select Week, Month or Year.", "Use the arrows to move to an earlier or later period."]],
        ["Export a report", ["Select Export.", "Choose PDF or CSV."]],
      ] },
    { group: "Admin", id: "parts", title: "Parts alerts", admin: true, image: shot("parts-alerts.png"),
      intro: "Get a warning when a part is being used often enough to restock.",
      sections: [
        ["Add a part", ["Open Parts Alerts and add a part.", "Enter the part name, alert limit and period in days.", "Select Save part."]],
        ["Read the alerts", "A part appears under Needs restocking when its use in the period reaches the limit. This counts use on jobs. It is not a stock count."],
      ] },
    { group: "Admin", id: "staff", title: "Staff accounts", admin: true, image: shot("staff-pg.png"),
      intro: "Only admins can invite or deactivate people.",
      sections: [
        ["Invite an employee", ["Open Staff and start a new invitation.", "Enter their full name, email address and role.", "Select Send invitation."]],
        ["Deactivate an account", ["Find the person in the list.", "Select Deactivate and confirm. You can reactivate them later."]],
        ["Share the shop calendar", "Select Sync calendar access on the Staff page if someone hasn't received the calendar invite."],
      ] },
];
