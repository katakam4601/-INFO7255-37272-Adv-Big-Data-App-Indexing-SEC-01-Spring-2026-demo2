# Demo 2 – REST API with OAuth, Redis, and Conditional Operations

## Overview

This project implements a secure RESTful API for managing health insurance plans.
The API is protected using **Google OAuth 2.0 authentication** and uses **Redis** as the data store.

The API supports full **CRUD operations** and advanced HTTP features like **ETags**, **Conditional Reads**, and **Conditional Writes**.

---

## Technologies Used

* Node.js
* Express.js
* Redis
* Google OAuth 2.0
* JWT (RS256)
* JWKS (Google Public Keys)
* Ajv JSON Schema Validation

---

## Security

The API is secured using **Google OAuth 2.0**.

Clients must send a **Bearer Token (Google ID Token)** in the Authorization header.

Example:

Authorization: Bearer <id_token>

The token is verified using Google's **JWKS public keys** with **RS256 signature validation**.

---

## API Endpoints

### Create Plan

POST /v1/plan

### Read Plan

GET /v1/plan/{id}

### Update Plan

PATCH /v1/plan/{id}

### Delete Plan

DELETE /v1/plan/{id}

---

## Conditional Operations

### Conditional Read

Header:

If-None-Match: <etag>

Response:

304 Not Modified

---

### Conditional Write

Header:

If-Match: <etag>

Response when mismatch:

412 Precondition Failed

---

## Partial Update (PATCH)

PATCH allows updating only specific fields.

Example:

{
"planType": "updatedNetwork"
}

---

## Data Storage

All plans are stored in **Redis** using the plan `objectId` as the key.

---

## Demo Flow

1. Unauthorized request → 401
2. Authorized request using OAuth token
3. Create plan (POST)
4. Read plan (GET)
5. Partial update (PATCH)
6. Conditional read using If-None-Match
7. Conditional write using If-Match
8. Delete plan (DELETE)

---

## Author

Saikumar Katakam
Master's in Information Systems
Northeastern University
