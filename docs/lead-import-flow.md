# Lead Import Specification and Architecture Flow

**Project:** `controfferta-backend`  
**Feature:** CSV Lead Ingestion and Bulk Import  
**Status:** Architecture Specification  

This document specifies the end-to-end architecture, frontend workflow, and backend API contract for importing leads from CSV files into Controfferta.

> **Key Rule:** Only authenticated administrators (`admin` and `super_admin`) can perform lead imports. Therefore, imported leads bypass the manual review phase and are **published immediately** (`status: 'accepted'`). They become instantly available in provider feeds, update category lead counters, and dispatch matching lead notifications.

---

## 1. Architectural Overview

The lead import workflow uses a **two-phase architecture**:
1. **Frontend-Driven Mapping & Preview (Next.js)**: Parsing, header detection, column mapping, and client-side validation occur in the browser without uploading raw files.
2. **Backend Bulk Ingestion (Express & Mongoose)**: Secure admin-only batch validation, immediate publication as `accepted`, database insertion, sequential UID generation, category cache invalidation, and notification dispatch.

```mermaid
sequenceDiagram
    autonumber
    actor Admin
    participant NextJS as Next.js Dashboard
    participant API as Express Backend (/api/v1)
    participant Redis as Redis Cache
    participant DB as MongoDB (Leads)
    participant Queue as BullMQ (Notifications)

    Admin->>NextJS: 1. Upload CSV file
    NextJS->>NextJS: 2. Parse CSV in-memory (PapaParse)
    Admin->>NextJS: 3. Map CSV headers to Lead fields
    NextJS->>NextJS: 4. Validate rows & render Preview Table
    Admin->>NextJS: 5. Review & click "Confirm & Publish"
    NextJS->>API: 6. POST /api/v1/leads/bulk-create { leads, options }
    Note over API: Authorized: Admin / SuperAdmin only
    API->>API: 7. Validate payload with Zod schema
    API->>DB: 8. Verify category existence
    API->>DB: 9. Insert leads with status: 'accepted' & auto-increment UIDs
    API->>Redis: 10. clearCategoryCache() (single cache invalidation)
    API->>Queue: 11. Queue matching lead notifications for providers
    API-->>NextJS: 12. Return import summary (success/failed counts)
    NextJS-->>Admin: 13. Display success toast & error report
```

---

## 2. Frontend Responsibilities (Next.js)

### Step 1: In-Memory CSV Parsing
- Use `papaparse` directly in the browser.
- No multipart file is sent over the network during parsing, eliminating server storage and memory overhead.

```typescript
import Papa from 'papaparse';

Papa.parse<Record<string, string>>(file, {
  header: true,
  skipEmptyLines: true,
  complete: results => {
    const rawHeaders = results.meta.fields || [];
    const rows = results.data;
    // proceed to mapping
  },
});
```

### Step 2: Column Mapping UI
The UI presents detected CSV columns on the left and dropdown selectors for Controfferta domain fields on the right.

| Target Field | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `title` | string | Yes | Project title (min 3, max 100 chars) |
| `description` | string | Yes | Scope of work (min 10 chars) |
| `category` | ObjectId / string | Yes | Category ID or Category Name |
| `address` | string | Yes | Full project address / city |
| `location.coordinates` | `[lon, lat]` | Optional | Default `[0, 0]` if coordinates not in CSV |
| `budgetRange.minimum` | number | Yes | Minimum budget in EUR (≥ 0) |
| `budgetRange.maximum` | number | Yes | Maximum budget in EUR (≥ minimum) |
| `timeline` | string | Yes | e.g. "Entro 1 mese", "ASAP" |
| `client.name` | string | Yes | Full client name |
| `client.email` | string | Yes | Valid email address |
| `client.phone.countryCode` | string | Optional | Default `+39` |
| `client.phone.number` | string | Yes | Client phone number |
| `client.address` | string | Optional | Defaults to project `address` if omitted |

### Step 3: Interactive Validation & Preview Table
- Display valid rows in green with an "importable" status.
- Highlight invalid rows in red/amber with actionable hints (e.g., *"Invalid email"*, *"Budget min cannot exceed max"*).
- Include options:
  - **Skip invalid rows**: Toggle whether to proceed with valid rows when some rows fail validation (`skipInvalid: true`).
  - Clear indicator that all imported rows will be **published immediately** to providers.

---

## 3. Backend API Specification

### Endpoint Details
- **Method & Path:** `POST /api/v1/leads/bulk-create`
- **Access Control:** `auth(UserRole.Admin, UserRole.SuperAdmin)`
- **Content-Type:** `application/json`

### Request Body Schema

```typescript
{
  options?: {
    skipInvalid?: boolean; // Default: false (atomic transaction vs tolerant batch)
  };
  leads: Array<{
    title: string;
    description: string;
    category: string; // Valid ObjectId or active Category Name
    address: string;
    location?: {
      type?: 'Point';
      coordinates: [number, number]; // [longitude, latitude]
    };
    budgetRange: {
      minimum: number;
      maximum: number;
    };
    timeline: string;
    client: {
      name: string;
      email: string;
      phone: {
        countryCode?: string; // Default: '+39'
        number: string;
      };
      address?: string;
    };
  }>;
}
```

### Request Example

```json
{
  "options": {
    "skipInvalid": true
  },
  "leads": [
    {
      "title": "Installazione Pannelli Fotovoltaici 6kW",
      "description": "Richiesta installazione impianto fotovoltaico su tetto a falda con batteria di accumulo.",
      "category": "665f1234567890abcdef1234",
      "address": "Via Giuseppe Garibaldi 12, Milano",
      "location": {
        "type": "Point",
        "coordinates": [9.1900, 45.4642]
      },
      "budgetRange": {
        "minimum": 8000,
        "maximum": 12000
      },
      "timeline": "Entro 3 mesi",
      "client": {
        "name": "Marco Rossi",
        "email": "marco.rossi@example.com",
        "phone": {
          "countryCode": "+39",
          "number": "3331234567"
        },
        "address": "Via Giuseppe Garibaldi 12, Milano"
      }
    }
  ]
}
```

### Response Example

```json
{
  "statusCode": 201,
  "success": true,
  "message": "Bulk leads published successfully",
  "data": {
    "total": 50,
    "importedCount": 48,
    "failedCount": 2,
    "importedLeadIds": [
      "665f1234567890abcdef1235",
      "665f1234567890abcdef1236"
    ],
    "errors": [
      {
        "index": 14,
        "title": "Ristrutturazione bagno",
        "reason": "Category 'Domotica' not found"
      },
      {
        "index": 29,
        "title": "Impianto Idraulico",
        "reason": "Minimum budget cannot exceed maximum"
      }
    ]
  }
}
```

---

## 4. Backend Processing Pipeline

1. **Access Control**:
   - Only `admin` and `super_admin` can call this route.
2. **Validation**:
   - Validate array length (max 500 records per request).
   - Validate each element using a Zod schema (`bulkCreateLeadValidation`).
3. **Category Resolution**:
   - Resolve `category` identifiers. If a client passes category names instead of ObjectIds, query `Category.find({ isDeleted: false })` once and map names to IDs in memory.
4. **Immediate Publication (`status: 'accepted'`)**:
   - Every lead is created with `status: LeadStatus.Accepted`. No pending review is required since the import is performed by administrators.
5. **Sequential UID Assignment**:
   - Leads use sequential `uid` (via `autoIncrementPlugin`). The service acquires the required counter range in batch to maintain sequential IDs efficiently.
6. **Database Insertion**:
   - If `skipInvalid: false` (atomic mode): Run inside a Mongoose transaction. Any single validation error aborts the entire batch.
   - If `skipInvalid: true`: Insert all valid leads via `Lead.insertMany(validLeads, { ordered: false })` and compile the error list.
7. **Cache Invalidation**:
   - Call `await clearCategoryCache()` once after insertion so `totalLeads` and category lists refresh across the system.
8. **Instant Notifications Dispatch**:
   - For all inserted leads, dispatch `notifyNewMatchingLead` so interested providers receive instant in-app notifications and emails.

---

## 5. Security and Operational Boundaries

- **Authentication:** Only authenticated staff (`admin` and `super_admin`) can call this endpoint.
- **Batch Size Limit:** Capped at 500 items per request. Larger CSVs should be chunked by the frontend or processed via background BullMQ jobs.
- **Rate Limiting:** Protected by dedicated admin rate-limiter to prevent accidental duplicate clicks.
