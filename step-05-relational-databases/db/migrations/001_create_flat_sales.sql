CREATE SCHEMA IF NOT EXISTS staging;

CREATE TABLE staging.flat_sales (
  sales_row_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id text NOT NULL,
  order_date date NOT NULL,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  customer_city text NOT NULL,
  product_name text NOT NULL,
  product_category text NOT NULL,
  unit_price text NOT NULL,
  quantity text NOT NULL,
  order_status text NOT NULL,
  payment_method text NOT NULL
);

INSERT INTO staging.flat_sales (
  order_id, order_date, customer_name, customer_email, customer_city,
  product_name, product_category, unit_price, quantity, order_status, payment_method
) VALUES
  ('SO-2025-001', '2025-01-08', 'Maya Chen', 'maya.chen@example.test', 'Toronto', 'LED desk lamp', 'Lighting', '34.00', '2', 'fulfilled', 'card'),
  ('SO-2025-001', '2025-01-08', 'Maya Chen', 'maya.chen@example.test', 'Toronto', 'Cable organizer', 'Office accessories', '8.50', '3', 'fulfilled', 'card'),
  ('SO-2025-002', '2025-01-22', 'Omar Reyes', 'omar.reyes@example.test', 'Hamilton', 'Thermal labels, shipping tape', 'Shipping supplies, Shipping supplies', '18.00, 6.25', '4, 2', 'fulfilled', 'bank transfer'),
  ('SO-2025-003', '2025-02-05', 'Priya Nair', 'priya.nair@example.test', 'Ottawa', 'Stackable storage bin', 'Storage', '12.75', '8', 'fulfilled', 'card'),
  ('SO-2025-004', '2025-02-19', 'Maya Chen', 'maya.chen@example.test', 'Toronto', 'Barcode scanner', 'Point of sale', '89.00', '1', 'fulfilled', 'card'),
  ('SO-2025-005', '2025-03-04', 'Ethan Brooks', 'ethan.brooks@example.test', 'London', 'Receipt paper roll', 'Point of sale', '3.20', '24', 'fulfilled', 'bank transfer'),
  ('SO-2025-006', '2025-03-21', 'Lina Haddad', 'lina.haddad@example.test', 'Mississauga', 'Reusable tote', 'Store supplies', '4.80', '20', 'fulfilled', 'card'),
  ('SO-2025-007', '2025-04-02', 'Omar Reyes', 'omar.reyes@example.test', 'Hamilton', 'Thermal labels', 'Shipping supplies', '18.00', '6', 'fulfilled', 'bank transfer'),
  ('SO-2025-008', '2025-04-17', 'Sofia Martin', 'sofia.martin@example.test', 'Kingston', 'Wireless keyboard', 'Electronics', '42.00', '3', 'fulfilled', 'card'),
  ('SO-2025-009', '2025-05-06', 'Maya Chen', 'maya.chen@example.test', 'Toronto', 'File box', 'Storage', '7.25', '10', 'fulfilled', 'card'),
  ('SO-2025-010', '2025-05-23', 'Noah Patel', 'noah.patel@example.test', 'Waterloo', 'Packing paper', 'Shipping supplies', '11.50', '5', 'fulfilled', 'bank transfer'),
  ('SO-2025-011', '2025-06-03', 'Priya Nair', 'priya.nair@example.test', 'Ottawa', 'Receipt paper roll', 'Point of sale', '3.20', '36', 'fulfilled', 'card'),
  ('SO-2025-012', '2025-06-18', 'Lina Haddad', 'lina.haddad@example.test', 'Mississauga', 'Shelf label holder', 'Store supplies', '2.40', '30', 'fulfilled', 'card'),
  ('SO-2025-013', '2025-07-09', 'Ethan Brooks', 'ethan.brooks@example.test', 'London', 'Handheld barcode scanner', 'Point of sale', '94.00', '2', 'fulfilled', 'bank transfer'),
  ('SO-2025-014', '2025-07-24', 'Sofia Martin', 'sofia.martin@example.test', 'Kingston', 'Bubble mailer', 'Shipping supplies', '0.85', '50', 'fulfilled', 'card'),
  ('SO-2025-015', '2025-08-05', 'Noah Patel', 'noah.patel@example.test', 'Waterloo', 'Stackable storage bin', 'Storage', '12.75', '12', 'fulfilled', 'bank transfer'),
  ('SO-2025-016', '2025-08-20', 'Maya Chen', 'maya.chen@example.test', 'Toronto', 'LED desk lamp', 'Lighting', '34.00', '4', 'fulfilled', 'card'),
  ('SO-2025-017', '2025-09-02', 'Omar Reyes', 'omar.reyes@example.test', 'Hamilton', 'Shipping tape, packing paper', 'Shipping supplies, Shipping supplies', '6.25, 11.50', '8, 3', 'fulfilled', 'bank transfer'),
  ('SO-2025-018', '2025-09-19', 'Priya Nair', 'priya.nair@example.test', 'Ottawa', 'Wireless keyboard', 'Electronics', '42.00', '2', 'fulfilled', 'card'),
  ('SO-2025-019', '2025-10-07', 'Lina Haddad', 'lina.haddad@example.test', 'Mississauga', 'Reusable tote', 'Store supplies', '4.80', '40', 'fulfilled', 'card'),
  ('SO-2025-020', '2025-10-22', 'Ethan Brooks', 'ethan.brooks@example.test', 'London', 'Barcode scanner', 'Point of sale', '89.00', '1', 'fulfilled', 'bank transfer'),
  ('SO-2025-021', '2025-11-04', 'Sofia Martin', 'sofia.martin@example.test', 'Kingston', 'File box', 'Storage', '7.25', '18', 'fulfilled', 'card'),
  ('SO-2025-022', '2025-11-18', 'Noah Patel', 'noah.patel@example.test', 'Waterloo', 'Cable organizer', 'Office accessories', '8.50', '12', 'fulfilled', 'bank transfer'),
  ('SO-2025-023', '2025-12-03', 'Maya Chen', 'maya.chen@example.test', 'Toronto', 'Thermal labels', 'Shipping supplies', '18.00', '10', 'fulfilled', 'card'),
  ('SO-2025-024', '2025-12-16', 'Nia Okafor', 'nia.okafor@example.test', 'Guelph', 'Thermal label printer', 'Point of sale', '129.00', '1', 'fulfilled', 'card');
