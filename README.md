# Winona | Multi-Store Inventory Intelligence

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/PostgreSQL-316192?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white" alt="Vite" />
</p>

> **Status:** Under active development.

Winona is a web-based inventory and stock management system built for businesses that operate **several stores**. It tracks products, stock movements and reports per store, and adds an analytics layer that turns raw inventory data into actionable alerts: what is about to run out, what is tying up capital, and when to reorder.

---

## 📸 Preview

**Dashboard**
![Dashboard](media/dasbord.png)

**Products**
![Products](media/Produto.png)

**Stock Movements**
![Stock movements](media/stock.png)

**Alerts**
![Alerts](media/alertas.png)

**Intelligence**
![Intelligence](media/inte.png)

**Reports**
![Reports](media/rela.png)

---

## 🧩 Core Modules

| Module | What it does |
| :--- | :--- |
| **Dashboard** | Real-time overview of stock health and key indicators. |
| **Products** | SKUs, categories and suppliers, each product belonging to a single store. |
| **Stock Movements** | Entries, exits, losses and transfers. |
| **Alerts** | Critical stock warnings generated from consumption history. |
| **Intelligence** | Demand trends, ABC classification and reorder analysis. |
| **Reports** | Consolidated reports per store, or across all stores for admins. |
| **Stores** | Admin area to create stores and assign their managers. |

---

## 🧠 Intelligence

Winona doesn't just store data, it analyses it. The analytics module is rule-based and runs on each store's own history:

* **Stockout forecast:** estimates when an item will run out based on its consumption history.
* **Tied-up capital:** flags stagnant items that are holding cash without moving.
* **Reorder analysis:** crosses current stock with supplier lead time to suggest when to order.
* **Demand trend:** compares the second half of the last 30 days against the first half, per product.
* **ABC classification:** distributes inventory value across classes A, B and C.

---

## 🏬 Multi-Store Architecture

Every product belongs to exactly one store, and every request is scoped to the user's store automatically by a middleware layer, so the same pages serve every role without leaking data between stores.

| Role | Access |
| :--- | :--- |
| **Admin** | Owner of the platform. Sees every store, creates and edits stores, assigns managers. |
| **Manager** | Tied to a single store. Uses the same dashboard, products, movements, intelligence and reports pages, filtered to that store. |
| **Operator** | Staff member added inside a store. |
| **Pending** | Default role after sign-up. Waits on a holding screen until an admin assigns a store. |

**Manager assignment flow:** a new user signs up with name, email and password and becomes *pending*. The admin then creates or edits a store and picks the manager from the list of pending users. Assigning the store and promoting the user to manager happen in a **single database transaction**. The same list is used to reassign a manager on an existing store; the previous manager goes back to *pending*.

---

## 🛠️ Tech Stack

* **Backend:** Node.js, TypeScript, REST API (`/api/v1`)
* **Database:** PostgreSQL, with SQL migrations
* **Frontend:** Vite, JavaScript
* **Auth:** token-based, with role checks on protected routes

---

## 🚀 Getting Started

**Requirements:** Node.js and a running PostgreSQL instance.

```bash
# 1. Clone the repository
git clone https://github.com/Helder-Maneco/Winona.git
cd Winona

# 2. Backend
cd backend
npm install
cp .env.example .env      # then fill in your database credentials and secrets
# run the SQL migrations against your database (see the migrations folder)
npm run dev

# 3. Frontend (in a second terminal)
cd ../frontend
npm install
npm run dev
```

The first admin account is created directly in the database.

---

## 👤 Author

Built by **Hélder Maneco** — [GitHub](https://github.com/Helder-Maneco) · [LinkedIn](https://www.linkedin.com/in/h%C3%A9lder-maneco/)
