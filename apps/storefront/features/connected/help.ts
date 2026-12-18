import type { HelpTopic } from '../support/help-topics';

type Topic = {title:string;summary:string;sections:{title:string;body:string}[];action:{href:string;text:string}};
export const connectedHelp:Record<HelpTopic,Topic> = {
  delivery:{title:'Delivery & tracking',summary:'Check a delivery option and follow your order through dispatch.',sections:[
    {title:'Delivery at checkout',body:'Select the destination and service and enter the delivery postcode. Checkout checks product availability for that territory and displays the delivery charge before you create the order.'},
    {title:'Follow a shipment',body:'Use the reference, email and postcode from your order to see its status, carrier and tracking reference. Account holders can also open their order history.'}],
    action:{href:'/track',text:'Track an order'}},
  returns:{title:'Returns & refunds',summary:'Request a return and check any recorded refund.',sections:[
    {title:'Start a return',body:'Open the dispatched order in your account or through tracking, enter the reason and submit your request. The team reviews returns through the order record.'},
    {title:'Review a refund',body:'Recorded refunds appear in your order details, including the amount refunded. Development payments and refunds are simulated.'}],
    action:{href:'/track',text:'Find an order'}},
  contact:{title:'Order support',summary:'Find the record for a delivery, payment or return query.',sections:[
    {title:'Order queries',body:'Use tracking to review the order, payment and dispatch details. Keep the reference with any correspondence. You can request a return from an eligible order.'},
    {title:'Account queries',body:'Your account contains email verification, password recovery, your saved delivery addresses and your professional application.'}],
    action:{href:'/track',text:'Open tracking'}},
  privacy:{title:'Privacy in development',summary:'See how account and order information is stored.',sections:[
    {title:'Test information',body:'Use fictional contact and practice details for this development store. Keep patient information and payment credentials out of account and checkout fields.'},
    {title:'Stored records',body:'The commerce service stores account, address, application and order records. A session cookie identifies signed-in customers. This browser keeps basket and saved-item identifiers and can retain access to guest orders in the current tab.'}],
    action:{href:'/cookies',text:'Manage preferences'}},
  terms:{title:'Development store',summary:'How the local catalogue and checkout work.',sections:[
    {title:'Test purchases',body:'The local catalogue contains synthetic product examples. Development payments and provider sandbox transactions support testing the purchase and fulfilment workflow.'},
    {title:'Commercial launch',body:'Customer-facing trading terms, operator details and approved products require confirmation before this store opens for real sales.'}],
    action:{href:'/shop',text:'Explore the catalogue'}},
};
