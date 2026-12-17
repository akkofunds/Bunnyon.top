\getenv private_pc_app_password PRIVATE_PC_APP_PASSWORD
\getenv private_pc_owner_salt PRIVATE_PC_OWNER_SALT
\getenv private_pc_owner_hash PRIVATE_PC_OWNER_HASH

CREATE ROLE guacamole_app LOGIN PASSWORD :'private_pc_app_password'
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
REVOKE CONNECT ON DATABASE guacamole FROM PUBLIC;
GRANT CONNECT ON DATABASE guacamole TO guacamole_app;
GRANT USAGE ON SCHEMA public TO guacamole_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO guacamole_app;
GRANT SELECT, USAGE ON ALL SEQUENCES IN SCHEMA public TO guacamole_app;

INSERT INTO guacamole_entity (name, type) VALUES ('pc-owner', 'USER');
INSERT INTO guacamole_user (entity_id, password_hash, password_salt, password_date)
SELECT entity_id, decode(:'private_pc_owner_hash', 'hex'), decode(:'private_pc_owner_salt', 'hex'), CURRENT_TIMESTAMP
FROM guacamole_entity WHERE name = 'pc-owner' AND type = 'USER';

INSERT INTO guacamole_system_permission (entity_id, permission)
SELECT entity_id, permission::guacamole_system_permission_type
FROM guacamole_entity
CROSS JOIN (VALUES ('ADMINISTER'), ('CREATE_CONNECTION'), ('CREATE_CONNECTION_GROUP'),
  ('CREATE_SHARING_PROFILE'), ('CREATE_USER'), ('CREATE_USER_GROUP')) AS permissions(permission)
WHERE name = 'pc-owner' AND type = 'USER';

INSERT INTO guacamole_user_permission (entity_id, affected_user_id, permission)
SELECT guacamole_user.entity_id, guacamole_user.user_id, permission::guacamole_object_permission_type
FROM guacamole_user JOIN guacamole_entity USING (entity_id)
CROSS JOIN (VALUES ('READ'), ('UPDATE'), ('ADMINISTER')) AS permissions(permission)
WHERE name = 'pc-owner' AND type = 'USER';

CREATE TABLE private_pc_bootstrap_complete (ready boolean PRIMARY KEY CHECK (ready));
INSERT INTO private_pc_bootstrap_complete VALUES (true);
