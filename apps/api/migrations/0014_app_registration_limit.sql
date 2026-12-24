-- Anyone can register an AI app. This keeps the ones nobody connected from filling the database. After an hour they no longer count, and are deleted.
CREATE TRIGGER `oauth_clients_unconnected` BEFORE INSERT ON `oauth_clients` BEGIN
  SELECT RAISE(ABORT, 'oauth: too many unconnected apps') WHERE (SELECT COUNT(*) FROM oauth_clients c WHERE c.created_at > NEW.created_at - 3600000
    AND NOT EXISTS (SELECT 1 FROM oauth_consents x WHERE x.client_id = c.client_id)) >= 100;
END;
