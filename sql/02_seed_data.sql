
USE tvms;
INSERT INTO drivers(licence_no,full_name,phone,email,address,licence_status) VALUES
('DL0420110001234','Aarav Sharma','9876501001','aarav@example.in','Sector 14, Gurugram','VALID'),
('HR2620190005678','Meera Verma','9876501002','meera@example.in','Sector 56, Gurugram','VALID'),
('DL0520180009012','Kabir Singh','9876501003','kabir@example.in','Dwarka, Delhi','SUSPENDED'),
('HR2620200003456','Isha Gupta','9876501004','isha@example.in','Sohna Road, Gurugram','VALID'),
('DL0720170007890','Rohan Das','9876501005','rohan@example.in','Vasant Kunj, Delhi','EXPIRED'),
('HR2620210001112','Ananya Rao','9876501006','ananya@example.in','Badshahpur, Gurugram','VALID');
INSERT INTO vehicles(registration_no,vehicle_type,make_model,colour,owner_driver_id,insurance_valid_till,puc_valid_till) VALUES
('HR26AB1234','CAR','Maruti Baleno','Blue',1,'2027-03-31','2027-01-31'),
('DL8CAF5678','TWO_WHEELER','Honda Activa','White',2,'2027-05-31','2026-12-31'),
('HR55CD9012','CAR','Hyundai i20','Grey',3,'2026-12-31','2027-02-28'),
('HR26EF3456','BUS','City Bus','Yellow',4,'2027-06-30','2027-04-30'),
('DL3CGH7890','TRUCK','Tata 407','White',5,'2027-02-28','2027-02-28'),
('HR26JK1122','TWO_WHEELER','TVS Jupiter','Black',6,'2027-08-31','2027-08-31');
INSERT INTO officers(badge_no,full_name,rank_title,station_name) VALUES
('GGM-104','Vikram Yadav','Sub Inspector','Traffic Police Gurugram'),
('GGM-118','Priya Nair','Assistant Sub Inspector','Traffic Police Sohna'),
('DEL-207','Amit Khanna','Head Constable','Traffic Police Dwarka');
INSERT INTO locations(location_name,area,city,state_name,latitude,longitude) VALUES
('IFFCO Chowk','MG Road','Gurugram','Haryana',28.472100,77.072600),
('Sohna Road Crossing','Sector 49','Gurugram','Haryana',28.421200,77.042100),
('Cyber Hub Junction','DLF Cyber City','Gurugram','Haryana',28.495000,77.088000),
('Dwarka Sector 10 Metro','Dwarka','Delhi','Delhi',28.581000,77.057000);
INSERT INTO violation_types(code,violation_name,description,base_fine,severity) VALUES
('OVS','Over-speeding','Driving above posted speed limit',2000,'HIGH'),
('HLM','Helmet not worn','Rider/passenger not wearing helmet',1000,'MEDIUM'),
('SBL','Signal jumping','Crossing red traffic signal',5000,'HIGH'),
('NIP','No insurance/PUC','Required vehicle document invalid',2000,'MEDIUM'),
('PARK','Illegal parking','Parking in a prohibited zone',500,'LOW'),
('DRD','Dangerous driving','Driving in a manner endangering road users',5000,'CRITICAL');
INSERT INTO violations(vehicle_id,driver_id,violation_type_id,officer_id,location_id,occurred_at,notes,status) VALUES
(1,1,1,1,1,'2026-10-02 09:15:00','Speed camera reading 78 km/h in 50 km/h zone','CONFIRMED'),
(2,2,2,2,2,'2026-10-03 18:20:00','Rider observed without helmet','CONFIRMED'),
(3,3,3,1,3,'2026-10-05 11:05:00','Crossed red signal','UNDER_REVIEW'),
(4,4,4,2,2,'2026-10-07 08:40:00','Pollution certificate expired','CONFIRMED'),
(5,5,5,3,4,'2026-10-09 14:30:00','Parked in no-parking area','CONFIRMED'),
(6,6,1,2,1,'2026-10-11 20:10:00','Speed camera reading 69 km/h in 50 km/h zone','CONFIRMED'),
(1,1,6,1,3,'2026-10-13 22:05:00','Dangerous lane changes reported','RECORDED'),
(2,2,5,2,2,'2026-10-15 10:00:00','Parked on pedestrian crossing','DISMISSED');
INSERT INTO evidence(violation_id,evidence_type,storage_uri,captured_at,verified) VALUES
(1,'RADAR','s3://tvms-demo/evidence/V001-radar.json','2026-10-02 09:15:00',TRUE),
(2,'PHOTO','s3://tvms-demo/evidence/V002-photo.jpg','2026-10-03 18:20:00',TRUE),
(3,'VIDEO','s3://tvms-demo/evidence/V003-video.mp4','2026-10-05 11:05:00',FALSE),
(4,'PHOTO','s3://tvms-demo/evidence/V004-photo.jpg','2026-10-07 08:40:00',TRUE),
(5,'PHOTO','s3://tvms-demo/evidence/V005-photo.jpg','2026-10-09 14:30:00',TRUE);
CALL sp_issue_challan(1,'2026-11-01');
CALL sp_issue_challan(2,'2026-11-02');
CALL sp_issue_challan(4,'2026-11-06');
CALL sp_issue_challan(5,'2026-11-08');
CALL sp_issue_challan(6,'2026-11-10');
INSERT INTO payments(challan_id,transaction_ref,amount,payment_method,payment_status) VALUES
(1,'UPI-DEMO-0001',1000,'UPI','SUCCESS'),
(2,'CARD-DEMO-0002',1000,'CARD','SUCCESS'),
(3,'UPI-DEMO-0003',2000,'UPI','SUCCESS');
