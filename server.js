const express = require('express');
const redis = require('redis');
const Ajv = require('ajv');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const jwksClient = require('jwks-rsa');
const schema = require('./schema.json');

const app = express();
const PORT = 3000;

// Disable Express's automatic ETag generation
app.set('etag', false);

app.use(express.json());

// Initialize Redis client
const redisClient = redis.createClient({
  socket: {
    host: 'localhost',
    port: 6379
  }
});

redisClient.on('error', (err) => console.error('Redis Client Error', err));

// Connect to Redis
(async () => {
  try {
    await redisClient.connect();
    console.log('✓ Connected to Redis');
  } catch (err) {
    console.error('✗ Failed to connect to Redis:', err.message);
  }
})();

// Initialize AJV
const ajv = new Ajv();
const validate = ajv.compile(schema);

// JWKS client to get Google's public keys for RS256 verification
const client = jwksClient({
  jwksUri: 'https://www.googleapis.com/oauth2/v3/certs'
});

// Function to get Google's public key
function getKey(header, callback) {
  client.getSigningKey(header.kid, (err, key) => {
    if (err) {
      callback(err);
    } else {
      const signingKey = key.getPublicKey();
      callback(null, signingKey);
    }
  });
}

// Middleware to verify JWT token
async function verifyToken(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    
    // Verify token with Google's public key (RS256)
    jwt.verify(token, getKey, {
      algorithms: ['RS256']
    }, (err, decoded) => {
      if (err) {
        return res.status(401).json({ error: 'Invalid token', details: err.message });
      }
      
      // Token is valid
      req.user = decoded;
      next();
    });
    
  } catch (error) {
    return res.status(401).json({ error: 'Authentication failed' });
  }
}

// Generate ETag
function generateETag(data) {
  return crypto.createHash('md5').update(JSON.stringify(data)).digest('hex');
}

// POST - Create plan (with authentication)
app.post('/v1/plan', verifyToken, async (req, res) => {
  try {
    const planData = req.body;
    
    const valid = validate(planData);
    if (!valid) {
      return res.status(400).json({
        error: 'Invalid JSON',
        details: validate.errors
      });
    }
    
    const objectId = planData.objectId;
    
    const existingPlan = await redisClient.get(objectId);
    if (existingPlan) {
      return res.status(409).json({
        error: 'Plan already exists',
        objectId: objectId
      });
    }
    
    await redisClient.set(objectId, JSON.stringify(planData));
    
    const etag = generateETag(planData);
    await redisClient.set(`${objectId}:etag`, etag);
    
    res.set('ETag', etag);
    res.status(201).json({
      message: 'Plan created successfully',
      objectId: objectId,
      etag: etag
    });
    
  } catch (error) {
    console.error('Error creating plan:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET - Read plan (with authentication and conditional read)
app.get('/v1/plan/:objectId', verifyToken, async (req, res) => {
  try {
    const objectId = req.params.objectId;
    
    const planData = await redisClient.get(objectId);
    
    if (!planData) {
      return res.status(404).json({ error: 'Plan not found' });
    }
    
    const plan = JSON.parse(planData);
    const currentETag = generateETag(plan);
    
    const clientETag = req.headers['if-none-match'];
    
    if (clientETag && clientETag === currentETag) {
      return res.status(304).end();
    }
    
    res.set('ETag', currentETag);
    res.status(200).json(plan);
    
  } catch (error) {
    console.error('Error reading plan:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT - Full update (with authentication and conditional write)
app.put('/v1/plan/:objectId', verifyToken, async (req, res) => {
  try {
    const objectId = req.params.objectId;
    const newPlanData = req.body;
    
    // Validate new data
    const valid = validate(newPlanData);
    if (!valid) {
      return res.status(400).json({
        error: 'Invalid JSON',
        details: validate.errors
      });
    }
    
    // Check if plan exists
    const existingPlanData = await redisClient.get(objectId);
    if (!existingPlanData) {
      return res.status(404).json({ error: 'Plan not found' });
    }
    
    const existingPlan = JSON.parse(existingPlanData);
    const currentETag = generateETag(existingPlan);
    
    // Conditional write - check If-Match header
    const clientETag = req.headers['if-match'];
    
    if (clientETag && clientETag !== currentETag) {
      return res.status(412).json({ 
        error: 'Precondition Failed',
        message: 'ETag does not match. Plan has been modified.'
      });
    }
    
    // Update plan
    await redisClient.set(objectId, JSON.stringify(newPlanData));
    
    const newETag = generateETag(newPlanData);
    await redisClient.set(`${objectId}:etag`, newETag);
    
    res.set('ETag', newETag);
    res.status(200).json({
      message: 'Plan updated successfully',
      objectId: objectId,
      etag: newETag
    });
    
  } catch (error) {
    console.error('Error updating plan:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH - Partial update (with authentication and conditional write)
app.patch('/v1/plan/:objectId', verifyToken, async (req, res) => {
  try {
    const objectId = req.params.objectId;
    const updates = req.body;
    
    // Check if plan exists
    const existingPlanData = await redisClient.get(objectId);
    if (!existingPlanData) {
      return res.status(404).json({ error: 'Plan not found' });
    }
    
    const existingPlan = JSON.parse(existingPlanData);
    const currentETag = generateETag(existingPlan);
    
    // Conditional write - check If-Match header
    const clientETag = req.headers['if-match'];
    
    if (clientETag && clientETag !== currentETag) {
      return res.status(412).json({ 
        error: 'Precondition Failed',
        message: 'ETag does not match. Plan has been modified.'
      });
    }
    
    // Merge updates with existing plan
    const updatedPlan = { ...existingPlan, ...updates };
    
    // Validate merged data
    const valid = validate(updatedPlan);
    if (!valid) {
      return res.status(400).json({
        error: 'Invalid JSON after merge',
        details: validate.errors
      });
    }
    
    // Update plan
    await redisClient.set(objectId, JSON.stringify(updatedPlan));
    
    const newETag = generateETag(updatedPlan);
    await redisClient.set(`${objectId}:etag`, newETag);
    
    res.set('ETag', newETag);
    res.status(200).json({
      message: 'Plan partially updated successfully',
      objectId: objectId,
      etag: newETag
    });
    
  } catch (error) {
    console.error('Error patching plan:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE - Delete plan (with authentication)
app.delete('/v1/plan/:objectId', verifyToken, async (req, res) => {
  try {
    const objectId = req.params.objectId;
    
    const result = await redisClient.del(objectId);
    
    if (result === 0) {
      return res.status(404).json({ error: 'Plan not found' });
    }
    
    await redisClient.del(`${objectId}:etag`);
    
    res.status(204).end();
    
  } catch (error) {
    console.error('Error deleting plan:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Start server
app.listen(PORT, () => {
  console.log(`✓ Server is running on http://localhost:${PORT}`);
});