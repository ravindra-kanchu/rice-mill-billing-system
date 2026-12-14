# Chittamma Rice Industries — Rice Mill Billing Website

**Build brief for Google AI Studio**  
**Status:** Simple first version / prototype  
**Business name:** Chittamma Rice Industries  
**Location:** Chintada  
**Phone number:** Add the mill's real phone number in Settings. Do not invent one.  
**Main goal:** Replace handwritten rice mill bills and ledger entries with a simple mobile-friendly website.

---

## 1. What we are building

Build a very simple website for **Chittamma Rice Industries**.

The website will be used by:
- **Owner (Admin):** My uncle. He should be able to see all bills and customer records.
- **Operator / Accountant:** Enters daily bills and payments.

The main purpose is to create bills quickly, save every bill, and allow the owner to check old customer transactions later.

The app must be easy for a person who is not comfortable with technical software. Do not make it look like complicated accounting software.

**Important for this first version:**
- Save all bill and customer information to a spreadsheet-style record.
- The owner should be able to view and download the records as an Excel (`.xlsx`) file.
- Do not build a paid database integration now.
- Keep the code structured so a proper database can be connected later.
- Do not show technical terms such as database, API, backend, stock ledger, or audit log to the mill operator.

## 2. Business heading and bill design

Show this business heading at the top of the website and on every bill:

**CHITTAMMA RICE INDUSTRIES**  
**Chintada**  
**Phone: [Owner enters the real phone number]**

The bill should be clean, compact and easy to read on a mobile phone. Use Telugu labels with familiar English words where helpful.

### Required bill format

The generated bill should look like this:

```text
CHITTAMMA RICE INDUSTRIES
Chintada
Phone: [Mill phone number]

🛒 రైస్ మిల్ బిల్లు

తేదీ: 2026-12-14 10:52 pm
పేరు: Ravindra
ఫోన్: [Customer phone, if provided]

బియ్యం: 200 kg × ₹45 = ₹9,000

మొత్తం: ₹9,000
ఇచ్చింది: ₹5,000
బాకీ: ₹4,000

ధన్యవాదాలు!
```

The date and time must be generated automatically using India time (Asia/Kolkata). Do not hard-code the sample date or customer name.

If the customer has no phone number, allow the bill to be saved. Phone number should be optional for a fully paid bill. If there is an outstanding balance, ask for a phone number so the owner can find the customer later.

## 3. Main screens

Keep only the following main sections in the first version:

1. **New Bill / కొత్త బిల్లు**
2. **Bills / బిల్లులు**
3. **Customers / కస్టమర్లు**
4. **Excel / Download**
5. **Settings / సెట్టింగ్స్**

Use a simple bottom navigation on mobile and a simple menu on desktop.

## 4. New Bill screen

This is the most important screen. It must be fast to fill in.

### Fields

- Customer name — required.
- Customer phone number — optional if fully paid; required if balance remains.
- Date and time — automatic.
- Product — start with Rice / బియ్యం.
- Quantity in kg — required.
- Rate per kg — required; show a default rate from Settings, but allow the operator to change it for this bill.
- Total amount — calculate automatically.
- Amount received / ఇచ్చింది — optional; default to zero.
- Balance / బాకీ — calculate automatically.

### Calculation

```text
Total amount = Quantity in kg × Rate per kg
Balance = Total amount − Amount received
```

Example:

```text
Rice = 200 kg
Rate = ₹45 per kg
Total = ₹9,000
Amount received = ₹5,000
Balance = ₹4,000
```

Use accurate currency calculations and display Indian currency formatting (for example, ₹1,23,456).

### Keep payment simple

Do not ask the operator whether the customer paid by cash, UPI, bank transfer, cheque, etc. Do not add payment method fields in this first version.

The operator only needs to enter **how much money was received now**.

Show payment status automatically:
- **Paid / చెల్లించారు** — balance is ₹0.
- **Partly Paid / కొంత చెల్లించారు** — some amount was received, but balance remains.
- **Not Paid / చెల్లించలేదు** — amount received is ₹0 and the full amount is pending.

This keeps the process simple while still supporting bills where the customer pays part of the amount, like the example above.

Validation:
- Amount received cannot be negative.
- Amount received cannot be greater than the bill total unless the owner later requests an advance-payment feature.
- Quantity and rate must be greater than zero.
- Show the total and balance immediately as the operator types.
- Before saving, show a clear bill preview.
- Disable the Save button while saving so the same bill is not created twice.

### Save action

When the operator taps **Save Bill / బిల్లు సేవ్ చేయండి**:
1. Save the bill permanently to the current spreadsheet storage.
2. Generate a unique bill number automatically.
3. Save customer details and bill details.
4. Show the completed bill in the exact format described above.
5. Provide buttons for **Copy Bill**, **WhatsApp Share**, and **New Bill**.

Do not show a success message or receipt until the save has actually succeeded.

## 5. Products and rates

For the first version, support these products:

- Rice / బియ్యం
- Broken rice / నూకలు
- Bran / తవుడు
- Husk / పొట్టు — include only after the owner confirms this is the correct local product name.

The owner can enable or disable products in Settings.

For the first version, a bill can contain one or more product rows. Each row contains:
- Product name.
- Quantity in kg.
- Rate per kg.
- Line amount.

The bill total is the sum of all line amounts.

Example:

```text
బియ్యం: 100 kg × ₹45 = ₹4,500
నూకలు: 10 kg × ₹20 = ₹200

మొత్తం: ₹4,700
ఇచ్చింది: ₹2,000
బాకీ: ₹2,700
```

Do not add complex farmer milling calculations, by-product deductions, yield calculations or purchase settlements to this first version. Those can be added after the owner confirms the actual business process.

## 6. Bills screen

Show all saved bills in a simple table/list.

Display:
- Bill number.
- Date.
- Customer name.
- Phone number.
- Total amount.
- Amount received.
- Balance.
- Payment status.

Features:
- Search by customer name, phone number or bill number.
- Filter by Today, Last 7 days, Last 30 days and custom date range.
- Open any bill to see its full receipt.
- Copy or share an old bill again.
- Do not allow ordinary operators to permanently delete bills.
- If a bill was entered incorrectly, provide a simple **Cancel Bill** action for Admin, with confirmation. Keep the cancelled bill visible in the records and do not erase it silently.

## 7. Customers screen

Save customer details so the owner does not need to enter the same information repeatedly.

Customer fields:
- Customer name.
- Phone number.
- Optional village/address.
- Date first added.

Features:
- Search by phone number or name.
- When an existing phone number is entered on a new bill, suggest the existing customer.
- Do not silently create duplicate customer records.
- A customer can have many bills.
- Open a customer to view all previous bills, total purchases, total amount paid and total outstanding balance.

If a family shares a phone number, allow the operator to select the correct customer rather than overwriting a name.

## 8. Owner / Admin access

The owner needs an Admin area protected by login.

Admin can:
- View all bills.
- View all customers.
- Search old transactions.
- See total sales for a selected date range.
- See total amount received.
- See total outstanding balance.
- Download all records as Excel.
- Change default product rates.
- Change mill name, address and phone number.
- Cancel an incorrect bill with a reason.

For the prototype, do not rely on a public/default PIN such as `1234` as the only security. Use a proper login if the selected storage service supports it. Do not put passwords or private keys in frontend source code.

The operator should only see the screens needed to create bills and find customers. Hide Admin settings from the operator, and enforce permissions in the storage/service layer as well as the UI.

## 9. Simple dashboard

Show a few useful summary cards:

- Today's total bills.
- Today's total sales.
- Today's amount received.
- Total outstanding amount.

Use clear Telugu + English labels. Do not call sales minus amount received “profit”. It is not profit.

Allow the owner to select Today, Last 7 days, Last 30 days or a custom date range.

## 10. Excel / spreadsheet storage for the first version

The owner's requirement is that every bill should be saved into a spreadsheet and downloadable in Excel format.

### Important implementation choice

A normal website running in a browser cannot safely and silently append data to an Excel file sitting on one person's computer, especially when the website is used from different phones or computers.

For this first shared version, use **Google Sheets as the live spreadsheet**, and provide an option to download the data as an Excel `.xlsx` file. Google Sheets can be opened and edited by the owner, and exported to Excel.

If the owner specifically requires a real Microsoft Excel workbook to be updated live, that requires a Microsoft 365 / OneDrive integration and authentication. Do not pretend a local Excel file is being updated automatically.

### Spreadsheet structure

Create one spreadsheet with these tabs:

#### Tab 1: Bills

One row per bill:
- Bill ID
- Bill number
- Date and time
- Customer ID
- Customer name
- Customer phone
- Total amount
- Amount received
- Balance
- Payment status
- Created by
- Bill status (Active / Cancelled)

#### Tab 2: Bill Items

One row per product in a bill:
- Bill ID
- Product name
- Quantity kg
- Rate per kg
- Line total

#### Tab 3: Customers

One row per customer:
- Customer ID
- Name
- Phone
- Village/address
- Date added

#### Tab 4: Settings

- Mill name
- Mill location
- Mill phone number
- Product names
- Default product rates

#### Tab 5: Activity

For important actions:
- Date and time
- User
- Action
- Bill/customer reference
- Reason, if applicable

Do not store all bills in one cell. Each bill and each bill item must be stored as separate rows so that the owner can filter and search the spreadsheet.

### Spreadsheet safety

- The website should be the normal way to enter bills.
- Do not expose the spreadsheet publicly.
- Do not put Google service-account credentials or private secrets in frontend code.
- If Google Sheets is used, connect through a secure server-side Apps Script or server endpoint.
- Validate all values before saving.
- Prevent duplicate saves if the operator taps Save more than once.
- If the internet is unavailable, clearly show that the bill was not saved. Do not show a fake success receipt.
- The owner must be able to download a backup as `.xlsx` or `.csv`.

## 11. WhatsApp and copy receipt

After saving, provide:
- **Copy Bill** — copy the complete receipt text.
- **WhatsApp Share** — open WhatsApp with the bill text pre-filled. The operator checks it and taps Send.
- Do not claim that the message was delivered automatically.

Use a readable, compact message. Include the business heading, location, phone, bill date, customer, items, total, amount received and balance.

## 12. Design requirements

- Mobile-first; most entries will be made on a phone.
- Simple, clean design with large buttons.
- Telugu labels with English support.
- Use ₹ for amounts and kg for quantities.
- Use the business heading **CHITTAMMA RICE INDUSTRIES**.
- Show **Chintada** under the heading.
- Phone number must come from Settings; do not invent it.
- Use a professional rice mill/business look, not a flashy e-commerce design.
- Forms should be short.
- Avoid technical terms and unnecessary questions.
- Do not show payment-method choices.
- Clearly distinguish Paid, Partly Paid and Not Paid.
- Ask for confirmation before cancelling a bill.
- Make the bill preview look like a small printed receipt.

## 13. Suggested development stages

### Stage 1 — Build the simple working website
- Business heading and Settings.
- New Bill form.
- Automatic total and balance calculation.
- Save bills to Google Sheets.
- Bill receipt preview.
- Copy and WhatsApp share.
- Bills list and customer search.
- Basic owner dashboard.
- Excel download/export.

### Stage 2 — Test with the owner
- Enter sample bills from the existing handwritten book.
- Compare totals and balances with the book.
- Ask the owner/accountant to use the app on a phone.
- Fix confusing Telugu labels and form fields.
- Confirm product names and rates.

### Stage 3 — Add after the first version is approved
- Proper database integration if required.
- More detailed farmer/paddy milling workflow.
- Stock management.
- Advanced reports.
- PDF printing.
- Separate user accounts and permissions.
- Automatic backups and restore.

Do not build Stage 3 features before the owner approves the simple billing workflow.

## 14. Acceptance tests

The first version is ready for owner testing only if all these work:

1. The website shows CHITTAMMA RICE INDUSTRIES, Chintada and the configured mill phone number.
2. The operator can create a bill for a customer.
3. `200 kg × ₹45` correctly calculates to `₹9,000`.
4. If amount received is `₹5,000`, balance is `₹4,000`.
5. If amount received is zero, status is Not Paid.
6. If amount received equals the total, status is Paid.
7. If amount received is between zero and the total, status is Partly Paid.
8. A customer can have multiple bills.
9. Searching by phone number finds the correct customer and previous bills.
10. Each saved bill appears in the spreadsheet.
11. Each product line is saved as a separate row in Bill Items.
12. The owner can download and open the data in Excel.
13. Copy Bill and WhatsApp Share show the correct receipt details.
14. A failed save does not display a false success message.
15. Cancelling a bill does not silently erase its history.

---

## 15. Instructions to Google AI Studio

Read this complete document before generating code.

Build a working, responsive web application for **Chittamma Rice Industries, Chintada**.

Priorities:
1. Simple bill creation.
2. Correct amount and balance calculations.
3. Saving every bill and customer to the spreadsheet.
4. Searching previous bills and customer history.
5. Downloading records as Excel.
6. A clean mobile-first Telugu + English user interface.

Do not overcomplicate the application. Do not add payment-method selection, complicated accounting concepts, farmer milling calculations or advanced inventory features in this first version.

Use Google Sheets as the temporary shared spreadsheet storage if it can be connected securely. If Google Sheets credentials/configuration are not available, build the UI and clearly explain the exact setup required. Do not silently replace shared storage with browser localStorage and claim that all devices share the same data.

Keep the data access code separate so a database can be integrated later without rewriting the entire UI.

Use demo data only until the owner approves the application. Never invent the mill's phone number or actual product rates.

Before finishing, provide:
- What features are working.
- Which spreadsheet setup steps are still required.
- Which environment variables or secrets must be configured (names only; never expose secret values).
- How to run the application.
- How to deploy it.
- How to test a bill against the handwritten ledger.

**Most important:** Keep the website simple enough that the owner or accountant can create a correct bill in less than a minute.
